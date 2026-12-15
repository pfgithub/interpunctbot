// A minimal fake Discord: REST over HTTP + gateway over WebSocket.
//
// The bot under test runs as a real child process behind the edge, whose
// DISCORD_API_URL points here. Tests drive it by dispatching gateway events and
// assert on the REST calls it makes. Nothing here knows which Discord library the
// bot uses: only the protocol.
//
// Any REST route that isn't implemented is answered with an error AND recorded
// in `unhandled`; `useBot` fails the test if any are left at its end.
// Implement routes as the bot turns out to need them (fake-discord/routes/, one file per kind of resource).
//
// The parts: fake-discord/world.ts (ids, permissions, the world's objects and how they look
// on the wire), protocol.ts (recorded calls, Discord's errors, pings, held responses),
// checks.ts (what Discord refuses in a body), routes.ts (the REST routes) and text.ts.
// This file has the FakeDiscord itself: the HTTP and gateway servers, what tests do in the
// world, and waiting. Its members without `private` that look internal are routes.ts's.

import { EventEmitter } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, WebSocket } from "ws";
import { Latency } from "./latency.ts";
import {
	ALL_PERMISSIONS,
	FakeGuild,
	Perm as P,
	channelToApi,
	emojiToApi,
	memberToApi,
	roleToApi,
	shardOf,
	snowflake,
	type FakeChannel,
	type FakeEmoji,
	type FakeMessage,
	type FakeUser,
} from "./fake-discord/world.ts";
import {
	DiscordError,
	EPHEMERAL,
	HeldResponses,
	LOADING,
	MESSAGE_ROUTES,
	effectivePings,
	type FakeRoute,
	type InteractionReply,
	type OutsideRoute,
	type RecordedCall,
	type RecordedPing,
	type RouteHandler,
	type RouteParams,
	type RouteResult,
	type SentJson,
} from "./fake-discord/protocol.ts";
import { textDisplays } from "./fake-discord/text.ts";
import { checkMessageBody } from "./fake-discord/checks.ts";
import { installRoutes } from "./fake-discord/routes.ts";
import type {
	APIAllowedMentions,
	GatewayIdentifyData,
} from "discord-api-types/v10";
import type { RouteKey } from "../../src/lib/discord-routes";

/** A slash command the bot registered, as the fake stores it (the bot's JSON, read loosely). */
type RegisteredCommand = SentJson;

export * from "./fake-discord/world.ts";
export {
	effectivePings,
	HeldResponses,
	type CallRoute,
	type FakeRoute,
	type InteractionReply,
	type RecordedCall,
	type RecordedPing,
	type SentJson,
} from "./fake-discord/protocol.ts";
export { messageText } from "./fake-discord/text.ts";

export class FakeDiscord extends EventEmitter {
	readonly applicationId = snowflake();
	readonly botUser: FakeUser;
	readonly token = "fake-token." + Math.random().toString(36).slice(2);

	readonly guilds = new Map<string, FakeGuild>();
	readonly channels = new Map<string, FakeChannel>();
	readonly messages = new Map<string, FakeMessage>();

	/** id -> readable name, used by redact() to make snapshots stable */
	readonly names = new Map<string, string>();

	readonly calls: RecordedCall[] = [];
	readonly unhandled: RecordedCall[] = [];
	/** Bot messages that would ping @everyone/@here/roles (see effectivePings). */
	readonly pings: RecordedPing[] = [];
	/** Set by allowPings(); useBot() resets it after each test. */
	pingsAllowed = false;
	/**
	 * Interaction responses Discord would reject: a second initial response (40060), a
	 * response after the 3 s limit (10062), a followup/@original before any response.
	 * useBot() fails the test if any are left at the end.
	 */
	readonly interactionErrors: {
		route: FakeRoute;
		interaction: string;
		code: number;
		message: string;
	}[] = [];
	/** Discord's limit for the initial interaction response. */
	interactionDeadlineMs = 3000;
	/**
	 * Slow Discord: route template (e.g. "PUT /guilds/:guild/members/:user/roles/:role")
	 * -> milliseconds to wait before handling it. useBot() clears it after each test.
	 */
	readonly slowRoutes = new Map<FakeRoute, number>();
	/**
	 * Refused calls: route template -> how many of the next calls to it Discord refuses with
	 * 400 Invalid Form Body (code 50035), as for a body it doesn't take. useBot() clears it.
	 */
	readonly refuseRoutes = new Map<FakeRoute, number>();
	/**
	 * Slow answers: route template -> milliseconds between handling the request (it's recorded
	 * and visible to the test) and sending the HTTP response to the bot. Lets a test act while
	 * the bot is still waiting for Discord's answer. useBot() clears it after each test.
	 */
	readonly slowResponses = new Map<FakeRoute, number>();
	/**
	 * Held answers, by route template: the HTTP response is sent once the route is released
	 * (the request is handled and recorded first, as with slowResponses). useBot() clears
	 * them after each test, which releases what's still held.
	 */
	readonly heldResponses = new HeldResponses();
	/**
	 * Delays for every REST call and gateway event (latency.ts); none unless set, e.g.
	 * `discord.latency.set(DEMO_LATENCY)`. A slowRoutes delay comes on top.
	 */
	readonly latency = new Latency();
	/** REST requests received and not yet answered. */
	get inflight(): number {
		return this.inflightCount;
	}
	private inflightCount = 0;
	readonly gatewaySent: { op: number; t?: string; d: unknown }[] = [];
	presence: unknown = null;
	/** The `d` of the last IDENTIFY the bot sent. */
	lastIdentify: GatewayIdentifyData | null = null;

	private server!: http.Server;
	private wss!: WebSocketServer;
	/** connected, identified gateway sockets and their [shard id, shard count] */
	private sockets = new Map<WebSocket, [number, number]>();
	/** what GET /gateway/bot recommends */
	recommendedShards = 1;
	/** every IDENTIFY so far (shard ids, intents, token) */
	readonly identifies: GatewayIdentifyData[] = [];
	private seq = 0;
	readonly registeredCommands = new Map<string, RegisteredCommand>();
	/**
	 * Stubbed third-party HTTP, keyed by "host/path?query" without https://,
	 * e.g. discord.external.set("pastebin.com/raw/AbCd1234", { body: "..." }).
	 * A key ending in "*" matches any URL starting with the rest of it.
	 * Only hosts listed in no-network.cjs are redirected here.
	 */
	readonly external = new Map<
		string,
		{
			status?: number;
			body: string;
			contentType?: string;
			headers?: Record<string, string>;
		}
	>();
	readonly externalCalls: { method: string; url: string; body: string }[] =
		[];
	private routes: {
		key: FakeRoute;
		method: string;
		template: string;
		regex: RegExp;
		keys: string[];
		handler: RouteHandler;
	}[] = [];

	constructor() {
		super();
		this.setMaxListeners(100);
		this.botUser = {
			id: this.applicationId,
			username: "inter·punct",
			discriminator: "0000",
			global_name: null,
			avatar: null,
			bot: true,
		};
		this.names.set(this.applicationId, "user:bot");
		installRoutes(this);
	}

	static async start(port = 0): Promise<FakeDiscord> {
		const d = new FakeDiscord();
		await d.listen(port);
		return d;
	}

	get baseUrl(): string {
		return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
	}
	/** Value for the bot's DISCORD_API_URL. */
	get apiUrl(): string {
		return `${this.baseUrl}/api`;
	}

	private async listen(port: number): Promise<void> {
		this.server = http.createServer(
			(req, res) => void this.onHttp(req, res),
		);
		this.wss = new WebSocketServer({
			server: this.server,
			path: "/gateway",
		});
		this.wss.on("connection", (ws) => this.onGateway(ws));
		await new Promise<void>((r) =>
			this.server.listen(port, "127.0.0.1", r),
		);
	}

	async stop(): Promise<void> {
		this.latency.clear();
		// every connection, identified or not: server.close() waits for them
		for (const ws of this.wss.clients) ws.terminate();
		this.wss.close();
		await new Promise<void>((r) => this.server.close(() => r()));
	}

	/** Shards whose identify gets no READY (the session never starts); for tests that need it. */
	withholdReady = new Set<number>();

	/** Drops every gateway connection, as a network failure would; the shards reconnect. */
	dropGateway(): void {
		for (const ws of this.sockets.keys()) ws.terminate();
	}

	/**
	 * What a test changes about how the fake behaves, back to the defaults: useBot calls it
	 * after every test, so no setting leaks into the next one.
	 */
	resetBetweenTests(): void {
		this.slowRoutes.clear();
		this.refuseRoutes.clear();
		this.slowResponses.clear();
		this.heldResponses.clear();
		this.pingsAllowed = false;
		this.storeInteractionReplies = false;
		this.interactionDeadlineMs = 3000;
		this.latency.set({ restMs: 0, gatewayMs: 0, routes: {} });
		this.external.clear();
	}

	// ---------------------------------------------------------------- world

	makeUser(username: string, opts: { bot?: boolean } = {}): FakeUser {
		const user = {
			id: snowflake(),
			username,
			discriminator: "0",
			global_name: username,
			avatar: null,
			...(opts.bot ? { bot: true } : {}),
		};
		this.names.set(user.id, `user:${username}`);
		return user;
	}

	/**
	 * Replace snowflakes in any value with stable names (`<user:member>`,
	 * `<channel:general>`, …; unknown ones become `<id>`) so it can be snapshotted.
	 */
	redact<T>(value: T): T {
		const fix = (s: string) =>
			s
				.replace(/\d{17,20}/g, (id) => {
					const n = this.names.get(id);
					// a name can hold an id too (a ticket's channel is named after its member)
					return n
						? `<${n.replace(/\d{17,20}/g, (inner) => this.names.get(inner) ?? "id")}>`
						: "<id>";
					// default avatars of new-style (#0) users depend on the user id
				})
				.replace(
					/(cdn\.discordapp\.com\/embed\/avatars\/)\d+\.png/g,
					"$1<n>.png",
				);
		return JSON.parse(JSON.stringify(value), (_k, v) =>
			typeof v === "string" ? fix(v) : v,
		);
	}

	/**
	 * Create a guild containing the bot. The bot's permissions come from a
	 * managed role with `botPermissions`. If the bot is already connected the
	 * guild is delivered with GUILD_CREATE, like the bot being invited.
	 */
	/** `id`: a fixed guild id, for rows seeded before the bot starts (useBot's beforeStart). */
	createGuild(
		opts: {
			name?: string;
			owner?: FakeUser;
			botPermissions?: bigint;
			id?: string;
		} = {},
	): FakeGuild {
		const owner = opts.owner ?? this.makeUser("owner");
		const guild = new FakeGuild(
			this,
			opts.name ?? "test guild",
			owner,
			opts.id,
		);
		const botRole = guild.addRole(
			"inter·punct",
			opts.botPermissions ?? ALL_PERMISSIONS & ~P.Administrator,
		);
		guild.addMember(this.botUser, [botRole]);
		this.guilds.set(guild.id, guild);
		return guild;
	}

	/** Send GUILD_CREATE for a guild built with createGuild (after setting up channels etc). */
	deliverGuild(guild: FakeGuild): void {
		if (guild.delivered)
			throw new Error(
				"guild already delivered; later changes are dispatched as events",
			);
		guild.delivered = true;
		this.dispatch("GUILD_CREATE", guild.toGatewayPayload());
	}

	messageToApi(m: FakeMessage, withMember = true) {
		const guild = m.guild_id ? this.guilds.get(m.guild_id) : undefined;
		const member =
			guild && !m.webhook_id ? guild.members.get(m.author.id) : undefined;
		const { deleted: _d, reactions, ...rest } = m;
		// like Discord: the users the content mentions (with their member, in a guild) and the
		// roles
		const mentions = m.mentions.length
			? m.mentions
			: [
					...new Set(
						[...m.content.matchAll(/<@!?(\d+)>/g)].map(
							(x) => x[1]!,
						),
					),
				]
					.map((id) => guild?.members.get(id))
					.filter((mm) => mm !== undefined)
					.map((mm) => ({
						...mm.user,
						member: { ...memberToApi(mm), user: undefined },
					}));
		const mentionRoles = m.mention_roles.length
			? m.mention_roles
			: [...m.content.matchAll(/<@&(\d+)>/g)]
					.map((x) => x[1])
					.filter((id) => guild?.roles.some((r) => r.id === id));
		return {
			...rest,
			mentions,
			mention_roles: mentionRoles,
			tts: false,
			mention_everyone: false,
			reactions: reactions.map((r) => ({
				emoji: { id: null, name: r.emoji },
				count: r.user_ids.length,
				me: r.user_ids.includes(this.botUser.id),
			})),
			...(withMember && member
				? { member: { ...memberToApi(member), user: undefined } }
				: {}),
		};
	}

	/** MESSAGE_CREATE gateway payload: the message plus channel_type, like real Discord. */
	private messageCreateEvent(m: FakeMessage) {
		return {
			...this.messageToApi(m),
			channel_type: this.channels.get(m.channel_id)?.type,
		};
	}

	createMessage(
		channel: FakeChannel,
		author: FakeUser,
		content: string,
		extra: Partial<FakeMessage> = {},
	): FakeMessage {
		// `extra.id`: e.g. an old snowflake, for a message sent weeks ago
		const id = extra.id ?? snowflake();
		const msg: FakeMessage = {
			id,
			channel_id: channel.id,
			...(channel.guild_id ? { guild_id: channel.guild_id } : {}),
			author,
			content,
			type: 0,
			pinned: false,
			timestamp: new Date().toISOString(),
			edited_timestamp: null,
			embeds: [],
			attachments: [],
			components: [],
			mentions: [],
			mention_roles: [],
			reactions: [],
			flags: 0,
			deleted: false,
			...extra,
		};
		this.messages.set(id, msg);
		channel.last_message_id = id;
		return msg;
	}

	/** A guild member sends a message. Returns the message as stored. */
	userSends(
		channel: FakeChannel,
		user: FakeUser,
		content: string,
		extra: Partial<FakeMessage> = {},
	): FakeMessage {
		const msg = this.createMessage(channel, user, content, extra);
		this.dispatch("MESSAGE_CREATE", this.messageCreateEvent(msg));
		return msg;
	}

	/** A message that already existed before the bot connected / joined: stored, no gateway event. */
	existingMessage(
		channel: FakeChannel,
		author: FakeUser,
		content: string,
	): FakeMessage {
		return this.createMessage(channel, author, content);
	}

	/**
	 * A message the bot posted earlier (before a restart, or by an older version of the bot)
	 * with a button for each custom_id, five to a row: stored, no gateway event. For
	 * pressing buttons the bot's code no longer makes.
	 */
	botMessageWith(
		channel: FakeChannel,
		customIds: string[],
		content = "",
	): FakeMessage {
		const rows: unknown[] = [];
		for (let i = 0; i < customIds.length; i += 5)
			rows.push({
				type: 1,
				components: customIds.slice(i, i + 5).map((custom_id) => ({
					type: 2,
					style: 2,
					label: "button",
					custom_id,
				})),
			});
		return this.createMessage(channel, this.botUser, content, {
			components: rows,
		});
	}

	/**
	 * The message as a user's client shows it now: press its buttons later (clickButton,
	 * chooseInSelect) to press them as they were, after the bot has changed the message, the
	 * way someone does whose client hadn't caught up.
	 */
	olderRender(message: FakeMessage): FakeMessage {
		const copy = structuredClone(message);
		this.renders.set(copy, message.id);
		return copy;
	}
	/** olderRender copies → the id of the message they show */
	private readonly renders = new WeakMap<FakeMessage, string>();
	/** The stored message a message (or an older render of it) is. */
	private stored(message: FakeMessage): FakeMessage {
		const id = this.renders.get(message);
		return id === undefined ? message : (this.messages.get(id) ?? message);
	}

	/** A webhook (PluralKit, crossposts, integrations…) sends a message: no member object. */
	webhookSends(
		channel: FakeChannel,
		name: string,
		content: string,
	): FakeMessage {
		const webhookId = snowflake();
		const author: FakeUser = {
			id: webhookId,
			username: name,
			discriminator: "0000",
			global_name: null,
			avatar: null,
			bot: true,
		};
		const msg = this.createMessage(channel, author, content, {
			webhook_id: webhookId,
		});
		this.dispatch("MESSAGE_CREATE", this.messageCreateEvent(msg));
		return msg;
	}

	readonly dmChannels = new Map<string, FakeChannel>();
	/** Responses to interactions, keyed by interaction id, in order. */
	readonly interactionResponses = new Map<string, InteractionReply[]>();
	/** Component/modal interactions: the message they were triggered from. */
	interactionMessages = new Map<string, FakeMessage>();
	/** When each interaction was dispatched (for the 3 s initial-response limit). */
	interactionCreatedAt = new Map<string, number>();
	/** Who sent each interaction, where, and the command's name (for interaction replies). */
	private interactionSources = new Map<
		string,
		{ channel: FakeChannel; user: FakeUser; type: number; name?: string }
	>();

	/**
	 * Store interaction replies as messages, as Discord does: the reply (type 4, or the
	 * "thinking…" message of a type 5 that `@original` edits fill in) and each followup
	 * become messages in the channel, with `interaction_metadata`. Ephemeral ones (flag 64)
	 * are seen only by the user who interacted (`ephemeralFor`), get no gateway events and
	 * aren't readable over the channel routes. Off by default: the tests read responses
	 * from `interactionResponses`. The demo and flows (demo/) turn it on.
	 */
	storeInteractionReplies = false;
	/** Interaction id -> its reply message (storeInteractionReplies). */
	readonly replyMessages = new Map<string, FakeMessage>();
	/** Ephemeral message id -> the only user who sees it (storeInteractionReplies). */
	readonly ephemeralFor = new Map<string, string>();
	/** Message id -> the allowed_mentions it was sent or last edited with. */
	allowedMentions = new Map<string, APIAllowedMentions>();

	/**
	 * Who a stored message pings, by Discord's rules: the users its content mentions that
	 * allowed_mentions lets through (all of them without allowed_mentions), the replied
	 * message's author with `replied_user`, and @everyone / @here. Role pings are left out.
	 */
	pingsOf(m: FakeMessage): { users: string[]; everyone: boolean } {
		const am = this.allowedMentions.get(m.id);
		const parse: string[] =
			am == null ? ["everyone", "roles", "users"] : (am.parse ?? []);
		// a components v2 message mentions in its text displays
		const text = [m.content, ...textDisplays(m.components)].join("\n");
		const users = [...text.matchAll(/<@!?(\d+)>/g)]
			.map((x) => x[1]!)
			.filter(
				(id) =>
					parse.includes("users") || (am?.users ?? []).includes(id),
			);
		const ref = m.message_reference as { message_id: string } | undefined;
		if (m.type === 19 && ref && am?.replied_user) {
			const replied = this.messages.get(ref.message_id);
			if (replied) users.push(replied.author.id);
		}
		return {
			users: [...new Set(users)],
			everyone:
				parse.includes("everyone") && /@(everyone|here)/.test(text),
		};
	}

	/** The DM channel between the bot and `user` (created on first use, like Discord). */
	dmChannelFor(user: FakeUser): FakeChannel {
		let ch = this.dmChannels.get(user.id);
		if (!ch) {
			ch = {
				id: snowflake(),
				guild_id: "",
				name: "",
				type: 1,
				position: 0,
				permission_overwrites: [],
				last_message_id: null,
				recipient: user,
			};
			this.dmChannels.set(user.id, ch);
			this.channels.set(ch.id, ch);
			this.names.set(ch.id, `dm:${user.username}`);
		}
		return ch;
	}

	private memberPayload(
		guild: FakeGuild,
		user: FakeUser,
		channel?: FakeChannel,
	) {
		const m = guild.members.get(user.id);
		if (!m) throw new Error("user is not a member of the guild");
		return {
			...memberToApi(m),
			permissions: guild.permissionsFor(user.id, channel).toString(),
		};
	}

	private interactionBase(
		type: number,
		channel: FakeChannel,
		user: FakeUser,
	) {
		const guild = this.guilds.get(channel.guild_id)!;
		const id = snowflake();
		const token = "itoken-" + id;
		this.interactionResponses.set(id, []);
		this.interactionCreatedAt.set(id, Date.now());
		this.interactionSources.set(id, { channel, user, type });
		return {
			id,
			token,
			type,
			version: 1,
			application_id: this.applicationId,
			guild_id: guild.id,
			channel_id: channel.id,
			channel: channelToApi(channel),
			member: this.memberPayload(guild, user, channel),
			app_permissions: guild
				.permissionsFor(this.botUser.id, channel)
				.toString(),
			locale: "en-US",
			guild_locale: "en-US",
			entitlements: [],
			authorizing_integration_owners: {},
			context: 0,
		};
	}

	/**
	 * A user runs a slash command. `options` is the raw option tree, e.g.
	 * `[{ type: 1, name: "list", options: [] }]` for a subcommand.
	 */
	slashCommand(
		channel: FakeChannel,
		user: FakeUser,
		name: string,
		options: unknown[] = [],
		resolved?: unknown,
	) {
		const cmd = [...this.registeredCommands.values()].find(
			(c) => c.name === name,
		);
		resolved ??= this.resolvedFor(
			this.guilds.get(channel.guild_id)!,
			options,
		);
		const interaction = {
			...this.interactionBase(2, channel, user),
			data: {
				id: cmd?.id ?? snowflake(),
				name,
				type: 1,
				options,
				...(resolved ? { resolved } : {}),
			},
		};
		this.interactionSources.get(interaction.id)!.name = name;
		this.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	/**
	 * What Discord sends as `data.resolved` for the user, channel and role options in an
	 * option tree; undefined if there are none.
	 */
	resolvedFor(guild: FakeGuild, options: unknown[]) {
		const users: Record<string, unknown> = {};
		const members: Record<string, unknown> = {};
		const channels: Record<string, unknown> = {};
		const roles: Record<string, unknown> = {};
		let found = false;
		const walk = (opts: unknown[]) => {
			for (const o of opts as {
				type: number;
				value?: unknown;
				options?: unknown[];
			}[]) {
				if (o.options) walk(o.options);
				const id = String(o.value);
				if (o.type === 6) {
					const m = guild.members.get(id);
					if (!m) continue;
					users[id] = m.user;
					const { user: _u, ...member } = memberToApi(m);
					members[id] = member;
				} else if (o.type === 7) {
					const c = this.channels.get(id);
					if (!c) continue;
					channels[id] = {
						id: c.id,
						type: c.type,
						name: c.name,
						permissions: ALL_PERMISSIONS.toString(),
					};
				} else if (o.type === 8) {
					const r = guild.roles.find((x) => x.id === id);
					if (!r) continue;
					roles[id] = roleToApi(r);
				} else continue;
				found = true;
			}
		};
		walk(options);
		if (!found) return undefined;
		// like Discord: only the kinds that occur
		return Object.fromEntries(
			Object.entries({ users, members, channels, roles }).filter(
				([, v]) => Object.keys(v).length > 0,
			),
		);
	}

	/** A user right-clicks `message` and picks the message command `name` (Apps → name). */
	messageCommand(message: FakeMessage, user: FakeUser, name: string) {
		const cmd = [...this.registeredCommands.values()].find(
			(c) => c.name === name && c.type === 3,
		);
		const channel = this.channels.get(message.channel_id)!;
		const interaction = {
			...this.interactionBase(2, channel, user),
			data: {
				id: cmd?.id ?? snowflake(),
				name,
				type: 3,
				target_id: message.id,
				resolved: {
					messages: {
						[message.id]: this.messageToApi(message, false),
					},
				},
			},
		};
		this.interactionSources.get(interaction.id)!.name = name;
		this.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	/**
	 * Discord only sends a component interaction for a custom_id that is on the message, so
	 * a test that aims at any other id is wrong: it throws.
	 */
	private requireComponent(message: FakeMessage, customId: string): void {
		const ids: string[] = [];
		const walk = (list: unknown): void => {
			for (const c of (list ?? []) as {
				custom_id?: string;
				components?: unknown;
				accessory?: unknown;
			}[]) {
				if (c.custom_id !== undefined) ids.push(c.custom_id);
				walk(c.components);
				if (c.accessory) walk([c.accessory]);
			}
		};
		walk(message.components);
		if (!ids.includes(customId))
			throw new Error(
				`fake-discord: no component with custom_id ${JSON.stringify(customId)} on message ${message.id} (it has ${JSON.stringify(ids)}); Discord wouldn't send this interaction`,
			);
	}

	/** A user clicks a button on `message`. */
	clickButton(shown: FakeMessage, user: FakeUser, customId: string) {
		this.requireComponent(shown, customId);
		const message = this.stored(shown);
		const channel = this.channels.get(message.channel_id)!;
		const interaction = {
			...this.interactionBase(3, channel, user),
			message: this.messageToApi(message, false),
			data: { custom_id: customId, component_type: 2 },
		};
		this.interactionMessages.set(interaction.id, message);
		this.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	/** Wait for the first response to an interaction (callback, or edit of the original). */
	async waitForInteractionResponse(
		interaction: { id: string },
		opts: { timeout?: number; nth?: number } = {},
	): Promise<SentJson> {
		const nth = opts.nth ?? 0;
		const deadline = Date.now() + (opts.timeout ?? 10_000);
		while (Date.now() < deadline) {
			const r = this.interactionResponses.get(interaction.id) ?? [];
			if (r.length > nth) return r[nth]!;
			await new Promise((res) => setTimeout(res, 20));
		}
		throw new Error(
			`no interaction response #${nth} for ${interaction.id} (got ${(this.interactionResponses.get(interaction.id) ?? []).length})`,
		);
	}

	/** Someone (not the bot) deletes a message. */
	userDeletes(msg: FakeMessage): void {
		msg.deleted = true;
		this.dispatch("MESSAGE_DELETE", {
			id: msg.id,
			channel_id: msg.channel_id,
			guild_id: msg.guild_id,
		});
	}

	/** A user pins a message: MESSAGE_UPDATE plus the "X pinned a message" system message. */
	userPins(msg: FakeMessage, by: FakeUser): FakeMessage {
		msg.pinned = true;
		this.dispatch("MESSAGE_UPDATE", this.messageToApi(msg));
		const channel = this.channels.get(msg.channel_id)!;
		return this.userSends(channel, by, "", {
			type: 6,
			message_reference: {
				message_id: msg.id,
				channel_id: msg.channel_id,
				guild_id: msg.guild_id,
			},
		});
	}

	// ---------------------------------------------------------------- feature helpers

	/**
	 * demo: any interaction, with `data` as Discord sends it (a modal of any components, a
	 * user command, …). `message`: the message a component or modal was used on.
	 */
	interact(
		type: number,
		channel: FakeChannel,
		user: FakeUser,
		data: Record<string, unknown>,
		opts: { message?: FakeMessage; name?: string } = {},
	) {
		const interaction = {
			...this.interactionBase(type, channel, user),
			...(opts.message
				? { message: this.messageToApi(opts.message, false) }
				: {}),
			data,
		};
		if (opts.message)
			this.interactionMessages.set(interaction.id, opts.message);
		if (opts.name)
			this.interactionSources.get(interaction.id)!.name = opts.name;
		this.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	// framework: a user chooses `values` in a select menu on `message` (component_type: the
	// select's type, found on the message; resolved: what Discord sends with entity selects)
	chooseInSelect(
		shown: FakeMessage,
		user: FakeUser,
		customId: string,
		values: string[],
		resolved?: unknown,
	) {
		const message = this.stored(shown);
		const channel = this.channels.get(message.channel_id)!;
		type Node = {
			custom_id?: string;
			type?: number;
			components?: Node[];
			accessory?: Node;
		};
		const find = (list: Node[]): Node | undefined =>
			list
				.map((c) =>
					c.custom_id === customId
						? c
						: find([
								...(c.components ?? []),
								...(c.accessory ? [c.accessory] : []),
							]),
				)
				.find((c) => c);
		this.requireComponent(shown, customId);
		const select = find(shown.components as Node[]);
		const interaction = {
			...this.interactionBase(3, channel, user),
			message: this.messageToApi(message, false),
			data: {
				custom_id: customId,
				component_type: select?.type ?? 3,
				values,
				...(resolved ? { resolved } : {}),
			},
		};
		this.interactionMessages.set(interaction.id, message);
		this.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	// framework: a user submits a modal of labels: `fields` maps each label's custom_id to
	// what Discord sends for its component (type plus value or values)
	submitLabelledModal(
		channel: FakeChannel,
		user: FakeUser,
		customId: string,
		fields: {
			[key: string]: { type: number; value?: unknown; values?: string[] };
		},
		opts: { message?: FakeMessage; resolved?: unknown } = {},
	) {
		const interaction = {
			...this.interactionBase(5, channel, user),
			...(opts.message
				? { message: this.messageToApi(opts.message, false) }
				: {}),
			data: {
				custom_id: customId,
				components: Object.entries(fields).map(([key, c], i) => ({
					type: 18,
					id: i * 2 + 1,
					component: { ...c, id: i * 2 + 2, custom_id: key },
				})),
				...(opts.resolved ? { resolved: opts.resolved } : {}),
			},
		};
		if (opts.message)
			this.interactionMessages.set(interaction.id, opts.message);
		this.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	// interactions: a user submits a modal (type 5) with a text input (custom_id "value"),
	// or several (an array: "value", "part2", "part3", …), optionally opened from a button on `message`.
	submitModal(
		channel: FakeChannel,
		user: FakeUser,
		customId: string,
		value: string | string[],
		message?: FakeMessage,
	) {
		const values = typeof value === "string" ? [value] : value;
		const interaction = {
			...this.interactionBase(5, channel, user),
			...(message ? { message: this.messageToApi(message, false) } : {}),
			data: {
				custom_id: customId,
				components: values.map((v, i) => ({
					type: 1,
					components: [
						{
							type: 4,
							custom_id: i === 0 ? "value" : "part" + (i + 1),
							value: v,
						},
					],
				})),
			},
		};
		if (message) this.interactionMessages.set(interaction.id, message);
		this.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	// framework: a user types in an autocompleted option of a slash command (type 4). `options`
	// as for slashCommand(), the option being typed with `focused: true`.
	autocomplete(
		channel: FakeChannel,
		user: FakeUser,
		name: string,
		options: unknown[],
	) {
		const interaction = {
			...this.interactionBase(4, channel, user),
			data: { id: snowflake(), name, type: 1, options },
		};
		this.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	// quickrank/settings: custom guild emojis. Stored on the guild as `emojis`, which
	// GUILD_CREATE carries; after delivery, changes are sent as GUILD_EMOJIS_UPDATE.
	addEmoji(guild: FakeGuild, name: string): FakeEmoji {
		const emoji: FakeEmoji = { id: snowflake(), name, roles: [] };
		guild.emojis.push(emoji);
		this.names.set(emoji.id, `emoji:${name}`);
		this.sendEmojis(guild);
		return emoji;
	}
	/** quickrank/settings: GUILD_EMOJIS_UPDATE with the guild's current emojis (no-op before delivery). */
	sendEmojis(guild: FakeGuild): void {
		if (!guild.delivered) return;
		this.dispatch("GUILD_EMOJIS_UPDATE", {
			guild_id: guild.id,
			emojis: guild.emojis.map(emojiToApi),
		});
	}
	/**
	 * quickrank: a user adds a reaction (MESSAGE_REACTION_ADD). `emoji` is a
	 * unicode string or a custom emoji from addEmoji(). Reactions are not stored
	 * on the message (only the bot's own reactions are, via REST).
	 */
	userReacts(
		msg: FakeMessage,
		user: FakeUser,
		emoji: string | { id: string; name: string },
	): void {
		// stored on the message (so REST reaction reads see it) + MESSAGE_REACTION_ADD
		const key =
			typeof emoji === "string" ? emoji : `${emoji.name}:${emoji.id}`;
		let r = msg.reactions.find((x) => x.emoji === key);
		if (!r) msg.reactions.push((r = { emoji: key, user_ids: [] }));
		if (!r.user_ids.includes(user.id)) r.user_ids.push(user.id);
		const guild = msg.guild_id ? this.guilds.get(msg.guild_id) : undefined;
		const member = guild?.members.get(user.id);
		this.dispatch("MESSAGE_REACTION_ADD", {
			user_id: user.id,
			channel_id: msg.channel_id,
			message_id: msg.id,
			...(msg.guild_id ? { guild_id: msg.guild_id } : {}),
			...(member ? { member: memberToApi(member) } : {}),
			emoji:
				typeof emoji === "string"
					? { id: null, name: emoji }
					: { id: emoji.id, name: emoji.name, animated: false },
			message_author_id: msg.author.id,
			burst: false,
			type: 0,
		});
	}

	/** A live (non-deleted) channel in a guild, by name. */
	channelNamed(guild: FakeGuild, name: string): FakeChannel | undefined {
		return guild.channels.find(
			(c) => c.name === name && this.channels.has(c.id),
		);
	}

	/** Someone (not the bot) deletes a channel. */
	userDeletesChannel(channel: FakeChannel): void {
		this.channels.delete(channel.id);
		const guild = this.guilds.get(channel.guild_id);
		if (guild) guild.channels.splice(guild.channels.indexOf(channel), 1);
		this.dispatch("CHANNEL_DELETE", channelToApi(channel));
	}

	// members: a user leaves (or is kicked from) a guild
	memberLeaves(guild: FakeGuild, user: FakeUser): void {
		guild.members.delete(user.id);
		this.dispatch("GUILD_MEMBER_REMOVE", { guild_id: guild.id, user });
	}

	/** The bot is kicked from (or the owner deletes) a guild: GUILD_DELETE without `unavailable`. */
	botRemovedFromGuild(guild: FakeGuild): void {
		this.guilds.delete(guild.id);
		this.dispatch("GUILD_DELETE", { id: guild.id });
	}

	/**
	 * The bot is removed from a guild while its sessions can't see it, then every gateway
	 * connection drops: the shards reconnect, can't resume and identify afresh, and the new
	 * READY just lacks the guild (Discord replays nothing for a session it didn't resume).
	 */
	botRemovedDuringGap(guild: FakeGuild): void {
		this.guilds.delete(guild.id);
		this.dropGateway();
	}

	/** The bot is invited back to a guild it was removed from (botRemovedFromGuild): GUILD_CREATE. */
	botRejoinsGuild(guild: FakeGuild): void {
		this.guilds.set(guild.id, guild);
		this.dispatch("GUILD_CREATE", guild.toGatewayPayload());
	}

	/**
	 * Discord sends GUILD_DELETE (not unavailable) although the bot is still in the guild,
	 * e.g. a stale removal: REST still shows the bot as a member.
	 */
	spuriousGuildDelete(guild: FakeGuild): void {
		this.dispatch("GUILD_DELETE", { id: guild.id });
	}

	/** A Discord outage makes a guild unavailable: GUILD_DELETE with `unavailable: true`. */
	guildOutage(guild: FakeGuild): void {
		guild.unavailable = true;
		this.dispatch("GUILD_DELETE", { id: guild.id, unavailable: true });
	}

	/** Messages the bot has posted in a channel (not deleted). */
	botMessagesIn(channel: FakeChannel): FakeMessage[] {
		return [...this.messages.values()].filter(
			(m) =>
				m.channel_id === channel.id &&
				m.author.id === this.botUser.id &&
				!m.deleted,
		);
	}

	/**
	 * The current test expects the bot to ping @everyone/@here or a role.
	 * Without this, useBot() fails any test in which a bot message would.
	 */
	allowPings(): void {
		this.pingsAllowed = true;
	}

	/** Record a message-creating/editing REST body that would ping @everyone/@here or a role. */
	private checkPings(route: FakeRoute, body: SentJson): void {
		const mentions = effectivePings(body);
		if (mentions.length)
			this.pings.push({
				route,
				mentions,
				content: body.content,
				allowed_mentions: body.allowed_mentions,
			});
	}

	// ---------------------------------------------------------------- waiting

	/** A position in the call log. Pass it as `after` to only see calls made from now on. */
	mark(): number {
		return this.calls.length;
	}

	/** Wait for a REST call matching `pred` (including ones already made since `after`, a mark()). */
	waitForCall(
		pred: (c: RecordedCall) => boolean,
		opts: { timeout?: number; after?: number } = {},
	): Promise<RecordedCall> {
		const after = opts.after ?? 0;
		const ok = (c: RecordedCall) => c.index >= after && pred(c);
		const existing = this.calls.find(ok);
		if (existing) return Promise.resolve(existing);
		const timeout = opts.timeout ?? 10_000;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.off("call", onCall);
				reject(
					new Error(
						`fake-discord: timed out after ${timeout}ms waiting for a REST call.\nCalls seen:\n` +
							this.calls
								.filter((c) => c.index >= after)
								.map(
									(c) =>
										`  ${c.method} ${c.path} -> ${c.status}`,
								)
								.join("\n"),
					),
				);
			}, timeout);
			const onCall = (c: RecordedCall) => {
				if (!ok(c)) return;
				clearTimeout(timer);
				this.off("call", onCall);
				resolve(c);
			};
			this.on("call", onCall);
		});
	}

	/** Bot posts a message in `channel` (optionally whose content matches). */
	waitForBotMessage(
		channel: FakeChannel,
		opts: { after?: number; timeout?: number; match?: RegExp } = {},
	): Promise<RecordedCall> {
		return this.waitForCall(
			(c) =>
				c.route === "POST /channels/:channel/messages" &&
				c.params.channel === channel.id &&
				(!opts.match || opts.match.test(c.body?.content ?? "")),
			opts,
		);
	}

	/** Calls made since `after` (a mark()). */
	callsSince(
		after: number,
		filter: (c: RecordedCall) => boolean = () => true,
	): RecordedCall[] {
		return this.calls.slice(after).filter(filter);
	}

	// ---------------------------------------------------------------- gateway

	/**
	 * Gateway echoes of REST actions go out on the next tick (after the REST
	 * response), but never after an event dispatched later: like real Discord,
	 * the gateway stream stays in the order things happened.
	 */
	private pendingDispatches: [string, unknown][] = [];
	dispatchSoon(t: string, d: unknown): void {
		this.pendingDispatches.push([t, d]);
		setImmediate(() => this.flushDispatches());
	}
	private flushDispatches(): void {
		const pending = this.pendingDispatches;
		this.pendingDispatches = [];
		for (const [t, d] of pending) this.dispatchNow(t, d);
	}

	dispatch(t: string, d: unknown): void {
		this.flushDispatches();
		this.dispatchNow(t, d);
	}

	/** One socket only (READY). */
	private dispatchTo(ws: WebSocket, t: string, d: unknown): void {
		const payload = { op: 0, t, s: ++this.seq, d };
		this.gatewaySent.push(payload);
		const text = JSON.stringify(payload);
		this.latency.gateway(() => ws.send(text));
	}

	private dispatchNow(t: string, d: unknown): void {
		const payload = { op: 0, t, s: ++this.seq, d };
		this.gatewaySent.push(payload);
		const text = JSON.stringify(payload);
		// like Discord: guild events go to the guild's shard, everything else (DMs) to shard 0
		const fields = (d ?? {}) as { guild_id?: unknown; id?: unknown };
		const guildId =
			typeof fields.guild_id === "string"
				? fields.guild_id
				: t.startsWith("GUILD_") && typeof fields.id === "string"
					? fields.id
					: undefined;
		let delivered = false;
		for (const [ws, [shard, count]] of this.sockets) {
			if ((guildId ? shardOf(guildId, count) : 0) === shard) {
				this.latency.gateway(() => ws.send(text));
				delivered = true;
			}
		}
		if (delivered && t === "MESSAGE_CREATE") {
			const { channel_id, id } = d as { channel_id: string; id: string };
			const unhandled =
				this.unhandledMessages.get(channel_id) ?? new Set();
			unhandled.add(id);
			this.unhandledMessages.set(channel_id, unhandled);
		}
	}

	/** Each channel's delivered messages the bot hasn't finished handling yet (barrier). */
	private readonly unhandledMessages = new Map<string, Set<string>>();
	private readonly handledListeners = new Set<() => void>();

	/** The bot finished handling a message (its messageHandled event, tests/harness/start-bot.ts). */
	messageHandled(channelId: string, messageId: string): void {
		const unhandled = this.unhandledMessages.get(channelId);
		if (!unhandled?.delete(messageId)) return;
		if (!unhandled.size) this.unhandledMessages.delete(channelId);
		for (const l of this.handledListeners) l();
	}

	/**
	 * Waits until the bot has handled every message delivered to `channel`, including the
	 * ones it sent there while handling them: their hooks and commands have finished, with
	 * whatever they sent. Instead of a sleep after a message whose effect is that nothing
	 * happens. It covers every message hook (autodelete and autopublish's background one too)
	 * and the command (src/bot/dispatcher.ts).
	 */
	barrier(channel: { id: string }, timeout = 10_000): Promise<void> {
		return new Promise((resolve, reject) => {
			const check = () => {
				if (this.unhandledMessages.has(channel.id)) return;
				// the echo of a message the bot just sent there, going out next tick
				if (
					this.pendingDispatches.some(
						([t, d]) =>
							t === "MESSAGE_CREATE" &&
							(d as { channel_id?: string }).channel_id ===
								channel.id,
					)
				)
					return;
				done();
				resolve();
			};
			const timer = setTimeout(() => {
				done();
				reject(
					new Error(
						`fake-discord: the bot didn't finish handling the messages in ${channel.id} within ${timeout}ms`,
					),
				);
			}, timeout);
			const done = () => {
				clearTimeout(timer);
				this.handledListeners.delete(check);
			};
			this.handledListeners.add(check);
			check();
		});
	}

	private onGateway(ws: WebSocket): void {
		const send = (p: {
			op: number;
			d: unknown;
			t?: string | null;
			s?: number | null;
		}) => ws.send(JSON.stringify({ t: null, s: null, ...p }));
		send({ op: 10, d: { heartbeat_interval: 41250 } });
		ws.on("message", (raw) => {
			// text frames arrive as one Buffer
			const msg = JSON.parse((raw as Buffer).toString());
			switch (msg.op) {
				case 1: // heartbeat
					send({ op: 11, d: null });
					break;
				case 2: {
					// identify
					if (msg.d.token !== this.token) {
						ws.close(4004, "Authentication failed.");
						return;
					}
					const [shard, count]: [number, number] = msg.d.shard ?? [
						0, 1,
					];
					this.sockets.set(ws, [shard, count]);
					this.lastIdentify = msg.d;
					this.identifies.push(msg.d);
					const mine = [...this.guilds.values()].filter(
						(g) => shardOf(g.id, count) === shard,
					);
					this.emit("identify", msg.d);
					this.flushDispatches();
					if (this.withholdReady.has(shard)) break;
					this.dispatchTo(ws, "READY", {
						v: 10,
						user: this.botUser,
						guilds: mine.map((g) => ({
							id: g.id,
							unavailable: true,
						})),
						session_id: "fake-session",
						resume_gateway_url:
							this.baseUrl.replace("http", "ws") + "/gateway",
						shard: msg.d.shard ?? [0, 1],
						application: { id: this.applicationId, flags: 0 },
					});
					for (const g of mine) {
						if (g.unavailable) continue;
						g.delivered = true;
						this.dispatch("GUILD_CREATE", g.toGatewayPayload());
					}
					break;
				}
				case 3: // presence update
					this.presence = msg.d;
					this.emit("presence", msg.d);
					break;
				case 8: {
					// request guild members (op 8): everything in one chunk
					const guild = this.guilds.get(msg.d.guild_id);
					if (!guild) break;
					const ids: string[] | undefined =
						msg.d.user_ids === undefined
							? undefined
							: [msg.d.user_ids].flat();
					const members = [...guild.members.values()].filter(
						(m) => !ids || ids.includes(m.user.id),
					);
					this.dispatchTo(ws, "GUILD_MEMBERS_CHUNK", {
						guild_id: guild.id,
						members: members.map(memberToApi),
						chunk_index: 0,
						chunk_count: 1,
						...(msg.d.nonce ? { nonce: msg.d.nonce } : {}),
					});
					break;
				}
				case 6: // resume: not supported, force a fresh identify
					send({ op: 9, d: false });
					break;
				default:
					break;
			}
		});
		ws.on("close", () => this.sockets.delete(ws));
	}

	// ---------------------------------------------------------------- REST

	/**
	 * Answers a route of the bot's route table (src/lib/discord-routes.ts), so the fake
	 * can't answer a route the bot may not call. A test checks it answers every one
	 * (tests/unit/fake-discord/fake-routes.test.ts).
	 */
	route<K extends RouteKey>(
		key: K,
		handler: RouteHandler<RouteParams<K>>,
	): void {
		this.addRoute(key, handler);
	}

	/**
	 * Answers a route the table doesn't list: the edge's own call (GET /gateway/bot), or
	 * a table route's special case, registered first so it's matched first (a template
	 * with a literal segment where the table has a parameter: `@original`).
	 */
	routeOutsideTable<T extends OutsideRoute>(
		key: T,
		handler: RouteHandler<RouteParams<T>>,
	): void {
		this.addRoute(key, handler);
	}

	/** The route keys answered, in the order they're matched. */
	answeredRoutes(): FakeRoute[] {
		return this.routes.map((r) => r.key);
	}

	private addRoute<T extends FakeRoute>(
		key: T,
		handler: RouteHandler<RouteParams<T>>,
	): void {
		const i = key.indexOf(" ");
		const method = key.slice(0, i);
		const template = key.slice(i + 1);
		const keys: string[] = [];
		const regex = new RegExp(
			"^" +
				template.replace(/:(\w+)/g, (_, k) => {
					keys.push(k);
					return "([^/]+)";
				}) +
				"$",
		);
		// the regex captures exactly the template's keys, so params has them all
		this.routes.push({
			key,
			method,
			template,
			regex,
			keys,
			handler: handler as RouteHandler,
		});
	}

	private async onHttp(
		req: http.IncomingMessage,
		res: http.ServerResponse,
	): Promise<void> {
		this.inflightCount++;
		try {
			await this.handleHttp(req, res);
		} finally {
			this.inflightCount--;
		}
	}

	private async handleHttp(
		req: http.IncomingMessage,
		res: http.ServerResponse,
	): Promise<void> {
		const url = new URL(req.url ?? "/", this.baseUrl);
		const { raw, body } = await readBody(req);
		if (url.pathname.startsWith("/__external/")) {
			this.answerExternal(req, url, raw, res);
			return;
		}
		// @discordjs/rest 2 sends "@original"/"@me" percent-encoded; Discord accepts both
		const path = url.pathname
			.replace(/^\/api(\/v\d+)?/, "")
			.replace(/%40/gi, "@");
		const query = Object.fromEntries(url.searchParams);
		const method = req.method ?? "GET";
		const call = recordCall(req, method, path, query, body);

		let result: RouteResult;
		const auth = req.headers.authorization;
		const isInteractionRoute =
			path.startsWith("/interactions/") || path.startsWith("/webhooks/");
		const match = this.routes.find(
			(r) => r.method === method && r.regex.test(path),
		);
		if (!isInteractionRoute && auth !== `Bot ${this.token}`) {
			result = {
				status: 401,
				body: { message: "401: Unauthorized", code: 0 },
			};
		} else if (!match) {
			result = {
				status: 501,
				body: {
					message: `fake-discord: unhandled route ${method} ${path}`,
					code: 0,
				},
			};
			this.unhandled.push(call);
		} else {
			result = await this.runRoute(match, path, call);
		}

		call.status = result.status;
		call.index = this.calls.length;
		this.calls.push(call);
		this.emit("call", call);
		// a request no route matched has no slow or held answer
		if (match) {
			const answerDelay = this.slowResponses.get(match.key);
			if (answerDelay)
				await new Promise((r) => setTimeout(r, answerDelay));
			await this.heldResponses.wait(match.key);
		}
		const json =
			result.body === undefined ? "" : JSON.stringify(result.body);
		res.writeHead(result.status, {
			...(json ? { "content-type": "application/json" } : {}),
		});
		res.end(json);
	}

	/** Stubbed third-party HTTP (see no-network.cjs): answers from `external`, else 404. */
	private answerExternal(
		req: http.IncomingMessage,
		url: URL,
		raw: string,
		res: http.ServerResponse,
	): void {
		const key = url.pathname.slice("/__external/".length) + url.search;
		this.externalCalls.push({
			method: req.method ?? "GET",
			url: "https://" + key,
			body: raw,
		});
		// exact key, else the longest "prefix*" key that matches
		const stub =
			this.external.get(key) ??
			[...this.external.entries()]
				.filter(
					([k]) => k.endsWith("*") && key.startsWith(k.slice(0, -1)),
				)
				.sort(([a], [b]) => b.length - a.length)[0]?.[1];
		if (!stub)
			this.unhandled.push({
				method: req.method ?? "GET",
				path: "https://" + key,
				route: `EXTERNAL ${key}`,
				params: {},
				query: {},
				body: raw,
				status: 404,
				at: Date.now(),
				index: -1,
			});
		res.writeHead(stub?.status ?? 404, {
			"content-type": stub?.contentType ?? "text/plain",
			...stub?.headers,
		});
		res.end(stub?.body ?? "fake-discord: no stub for https://" + key);
	}

	/**
	 * Runs a matched route for an authorized call: fills its params, waits out any test
	 * latency, applies a refusal the test asked for, checks pings, and turns a
	 * DiscordError into Discord's error answer (any other throw is a 500 and unhandled).
	 */
	private async runRoute(
		match: (typeof this.routes)[number],
		path: string,
		call: RecordedCall,
	): Promise<RouteResult> {
		const body = call.body;
		const m = match.regex.exec(path)!;
		match.keys.forEach(
			(k, i) => (call.params[k] = decodeURIComponent(m[i + 1]!)),
		);
		const route = match.key;
		call.route = route;
		const delay =
			(this.slowRoutes.get(route) ?? 0) + this.latency.rest(route);
		if (delay) await new Promise((r) => setTimeout(r, delay));
		try {
			const refuse = this.refuseRoutes.get(route) ?? 0;
			if (refuse > 0) {
				this.refuseRoutes.set(route, refuse - 1);
				throw new DiscordError(
					400,
					50035,
					"Invalid Form Body: refused by the test",
				);
			}
			if (MESSAGE_ROUTES.has(route)) {
				// interaction callbacks carry the message in `data` (types 4 and 7)
				const msgBody = route.endsWith("/callback")
					? [4, 7].includes(body?.type)
						? body.data
						: undefined
					: body;
				this.checkPings(route, msgBody);
			}
			return await match.handler({
				params: call.params,
				query: call.query,
				body,
			});
		} catch (e) {
			if (e instanceof DiscordError)
				return {
					status: e.status,
					body: { message: e.message, code: e.code },
				};
			this.unhandled.push(call);
			return {
				status: 500,
				body: {
					message: "fake-discord: handler crashed: " + String(e),
					code: 0,
				},
			};
		}
	}

	/** Edit a stored message (REST edit or interaction update) and send MESSAGE_UPDATE. */
	applyEdit(msg: FakeMessage, body: SentJson) {
		checkMessageBody(body, msg);
		if (body.content !== undefined) msg.content = body.content ?? "";
		if (body.allowed_mentions)
			this.allowedMentions.set(msg.id, body.allowed_mentions);
		if (body.embeds !== undefined) msg.embeds = body.embeds ?? [];
		if (body.components !== undefined) msg.components = body.components;
		if ((body.flags ?? 0) & (1 << 15)) msg.flags |= 1 << 15;
		if (body._files?.length || Array.isArray(body.attachments)) {
			// `attachments` lists the ones to keep; uploaded files are added
			const keep: string[] | undefined = body.attachments?.map(
				(a: { id: unknown }) => String(a.id),
			);
			msg.attachments = [
				...(keep
					? msg.attachments.filter((a) => keep.includes(a.id))
					: msg.attachments),
				...this.uploads(msg.channel_id, body._files ?? []),
			];
		}
		msg.flags &= ~LOADING;
		msg.edited_timestamp = new Date().toISOString();
		const api = this.messageToApi(msg);
		if (!this.ephemeralFor.has(msg.id))
			this.dispatchSoon("MESSAGE_UPDATE", api);
		return api;
	}

	/** Attachments for files uploaded with a message (multipart `files[n]`). */
	uploads(channelId: string, files: { filename: string; content: string }[]) {
		return files.map((f) => {
			const id = snowflake();
			const url = `https://cdn.discordapp.com/attachments/${channelId}/${id}/${f.filename}`;
			return {
				id,
				filename: f.filename,
				size: f.content.length,
				url,
				proxy_url: url,
			};
		});
	}

	/**
	 * The reply to an interaction as the message its user sees, ephemeral or not, to press
	 * its buttons. Stored already with storeInteractionReplies; otherwise made from the
	 * reply (the first response with a message, or the @original edit after a deferral),
	 * without a gateway event.
	 */
	replyMessage(interaction: { id: string }): FakeMessage {
		const stored = this.replyMessages.get(interaction.id);
		if (stored) return stored;
		const responses = this.interactionResponses.get(interaction.id) ?? [];
		const reply =
			responses.find((r) => r.kind === "edit_original") ??
			responses.find((r) => r.kind === "callback" && r.type === 4);
		if (!reply)
			throw new Error(
				`fake-discord: interaction ${interaction.id} has no reply message yet`,
			);
		const msg = this.storeReply(interaction.id, reply.data, false, false);
		if (!msg) throw new Error("fake-discord: unknown interaction");
		this.replyMessages.set(interaction.id, msg);
		return msg;
	}

	storeReply(
		interactionId: string,
		data: SentJson,
		loading = false,
		announce = true,
	) {
		const source = this.interactionSources.get(interactionId);
		if (!source) return undefined;
		const interacted = this.interactionMessages.get(interactionId);
		const original = this.replyMessages.get(interactionId);
		// EPHEMERAL, IS_COMPONENTS_V2, SUPPRESS_NOTIFICATIONS, SUPPRESS_EMBEDS
		const flags =
			(data?.flags ?? 0) & (EPHEMERAL | (1 << 15) | (1 << 12) | (1 << 2));
		const msg = this.createMessage(
			source.channel,
			this.botUser,
			data?.content ?? "",
			{
				embeds: data?.embeds ?? [],
				components: data?.components ?? [],
				attachments: this.uploads(
					source.channel.id,
					data?._files ?? [],
				),
				flags: flags | (loading ? LOADING : 0),
				// Discord's MessageInteractionMetadata: installed in the guild ("0"), the
				// message a component was on, the reply a followup follows
				interaction_metadata: {
					id: interactionId,
					type: source.type,
					user: source.user,
					authorizing_integration_owners: {
						"0": source.channel.guild_id,
					},
					...(source.name ? { name: source.name } : {}),
					...(interacted
						? { interacted_message_id: interacted.id }
						: {}),
					...(original
						? { original_response_message_id: original.id }
						: {}),
				},
				...(data?.poll ? { poll: data.poll } : {}),
			},
		);
		if (data?.allowed_mentions)
			this.allowedMentions.set(msg.id, data.allowed_mentions);
		if (flags & EPHEMERAL) this.ephemeralFor.set(msg.id, source.user.id);
		else if (announce)
			this.dispatchSoon("MESSAGE_CREATE", this.messageCreateEvent(msg));
		return msg;
	}

	/** A stored message is deleted by the bot (MESSAGE_DELETE unless it's ephemeral). */
	deleteStored(msg: FakeMessage) {
		msg.deleted = true;
		if (!this.ephemeralFor.has(msg.id))
			this.dispatchSoon("MESSAGE_DELETE", {
				id: msg.id,
				channel_id: msg.channel_id,
				guild_id: msg.guild_id,
			});
	}

	// helpers that throw Discord-shaped errors
	channelOr404(id: string): FakeChannel {
		const c = this.channels.get(id);
		if (!c) throw new DiscordError(404, 10003, "Unknown Channel");
		return c;
	}
	messageOr404(channelId: string, id: string): FakeMessage {
		const m = this.messages.get(id);
		if (
			!m ||
			m.deleted ||
			m.channel_id !== channelId ||
			this.ephemeralFor.has(m.id)
		)
			throw new DiscordError(404, 10008, "Unknown Message");
		return m;
	}
	requirePerm(channel: FakeChannel, perm: bigint): void {
		if (!channel.guild_id) return; // DM
		const guild = this.guilds.get(channel.guild_id)!;
		const perms = guild.permissionsFor(this.botUser.id, channel);
		if (!(perms & P.ViewChannel))
			throw new DiscordError(403, 50001, "Missing Access");
		if ((perms & perm) !== perm)
			throw new DiscordError(403, 50013, "Missing Permissions");
	}

	guildOr404(id: string): FakeGuild {
		const g = this.guilds.get(id);
		if (!g) throw new DiscordError(404, 10004, "Unknown Guild");
		return g;
	}
}

/**
 * A request's body: JSON parsed; a multipart upload as its payload_json with the files
 * kept as text in `_files`; anything else as `{ _raw, _contentType }`.
 */
async function readBody(
	req: http.IncomingMessage,
): Promise<{ raw: string; body: SentJson }> {
	const chunks: Buffer[] = [];
	for await (const c of req) chunks.push(c as Buffer);
	const rawBuf = Buffer.concat(chunks);
	const raw = rawBuf.toString("utf8");
	if (!raw) return { raw, body: undefined };
	const ct = req.headers["content-type"] ?? "";
	if (ct.includes("application/json")) return { raw, body: JSON.parse(raw) };
	if (!ct.includes("multipart/form-data"))
		return { raw, body: { _raw: raw, _contentType: ct } };
	// file uploads: payload_json + files[n]
	const form = await new Response(rawBuf, {
		headers: { "content-type": ct },
		// eslint-disable-next-line @typescript-eslint/no-deprecated -- enough for the fake's uploads
	}).formData();
	const payload = form.get("payload_json");
	const body: SentJson = JSON.parse(
		typeof payload === "string" ? payload : "{}",
	);
	body._files = [];
	for (const [field, value] of form.entries()) {
		if (field === "payload_json" || typeof value === "string") continue;
		body._files.push({
			field,
			filename: value.name,
			content: await value.text(),
		});
	}
	return { raw, body };
}

/** A call as recorded before routing: unrouted, with no status yet. */
function recordCall(
	req: http.IncomingMessage,
	method: string,
	path: string,
	query: Record<string, string>,
	body: SentJson,
): RecordedCall {
	const reason = req.headers["x-audit-log-reason"];
	return {
		method,
		path,
		route: `UNROUTED ${method} ${path}`,
		params: {},
		query,
		body,
		status: 0,
		at: Date.now(),
		index: -1,
		authorization: req.headers.authorization,
		auditLogReason:
			reason === undefined
				? undefined
				: decodeURIComponent(String(reason)),
	};
}
