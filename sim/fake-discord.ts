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
// The parts, in fake-discord/: world.ts (ids, permissions, the world's objects and how they
// look on the wire), protocol.ts (recorded calls, Discord's errors, pings, held responses),
// checks.ts (what Discord refuses in a body), text.ts, routes.ts and routes/ (the REST
// routes), rest.ts (answering HTTP requests through the route table), gateway.ts (the WebSocket
// connections and dispatching), actions.ts (what others than the bot do on Discord),
// interactions.ts (the interactions users make, and the replies as messages) and waiting.ts
// (waiting for calls, the barrier).
// This file has the FakeDiscord itself, the facade tests use: the world's state and what
// the bot did, the settings a test changes, making users and guilds, and the stored
// messages; the rest it hands to those modules. Its members without `private` that look
// internal are for the modules and routes.

import {
	ChannelType,
	MessageFlags,
	MessageType,
	RESTJSONErrorCodes as Code,
} from "discord-api-types/v10";
import { EventEmitter } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import { Latency } from "./fake-discord/latency.ts";
import {
	ALL_PERMISSIONS,
	FakeGuild,
	Perm as P,
	memberToApi,
	snowflake,
	type FakeChannel,
	type FakeMessage,
	type FakeName,
	type FakeUser,
} from "./fake-discord/world.ts";
import {
	DiscordError,
	HeldResponses,
	LOADING,
	mentionRules,
	type FakeRoute,
	type InteractionReply,
	type OutsideRoute,
	type RecordedCall,
	type RecordedPing,
	type RouteHandler,
	type RouteParams,
	type SentJson,
} from "./fake-discord/protocol.ts";
import { textDisplays } from "./fake-discord/text.ts";
import { checkMessageBody } from "./fake-discord/checks.ts";
import { installRoutes } from "./fake-discord/routes.ts";
import { Gateway } from "./fake-discord/gateway.ts";
import { Rest } from "./fake-discord/rest.ts";
import { Interactions } from "./fake-discord/interactions.ts";
import { Actions } from "./fake-discord/actions.ts";
import {
	EventHandling,
	MessageHandling,
	waitForBotMessage,
	waitForCall,
	type BotMessageOptions,
} from "./fake-discord/waiting.ts";
import type {
	APIAllowedMentions,
	GatewayIdentifyData,
} from "discord-api-types/v10";
import type { RouteKey } from "../src/edge-protocol/discord-routes.ts";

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

export class FakeDiscord extends EventEmitter {
	readonly applicationId = snowflake();
	readonly botUser: FakeUser;
	readonly token = "fake-token." + Math.random().toString(36).slice(2);

	readonly guilds = new Map<string, FakeGuild>();
	readonly channels = new Map<string, FakeChannel>();
	readonly messages = new Map<string, FakeMessage>();

	/** id -> what it is and its readable name, for redact() (`<kind:name>`) and the demo */
	readonly names = new Map<string, FakeName>();

	readonly calls: RecordedCall[] = [];
	readonly unhandled: RecordedCall[] = [];
	/** Bot messages that would ping @everyone/@here/roles (see effectivePings). */
	readonly pings: RecordedPing[] = [];
	/** Set by allowPings(); useBot() resets it after each test. */
	pingsAllowed = false;
	/**
	 * redact() also writes Discord's timestamps (`<t:1797654836:R>`) as `<t:…:R>`: for tests
	 * of messages that show the time something happened. useBot() resets it after each test.
	 */
	redactTimes = false;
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
		return this.rest.inflight;
	}
	readonly gatewaySent: { op: number; t?: string; d: unknown }[] = [];
	presence: unknown = null;
	/** The `d` of the last IDENTIFY the bot sent. */
	lastIdentify: GatewayIdentifyData | null = null;

	private server!: http.Server;
	private wss!: WebSocketServer;
	/** what GET /gateway/bot recommends */
	recommendedShards = 1;
	/** every IDENTIFY so far (shard ids, intents, token) */
	readonly identifies: GatewayIdentifyData[] = [];
	readonly registeredCommands = new Map<string, RegisteredCommand>();
	/** the test running now, for what the string review records (fake-discord/record.ts) */
	recordLabel = "";
	/**
	 * Stubbed third-party HTTP, keyed by "host/path?query" without https://,
	 * e.g. discord.external.set("pastebin.com/raw/AbCd1234", { body: "..." }).
	 * A key ending in "*" matches any URL starting with the rest of it.
	 * Only hosts listed in no-network.cjs are redirected here. `unreachable`: the connection
	 * drops with no answer, as when the site is down.
	 */
	readonly external = new Map<
		string,
		{
			unreachable?: boolean;
			status?: number;
			body: string;
			contentType?: string;
			headers?: Record<string, string>;
		}
	>();
	readonly externalCalls: { method: string; url: string; body: string }[] =
		[];
	/**
	 * Discord's scan of linked pictures, by URL: the flags (explicit 1, gore 2, self-harm 4)
	 * a message's media item with that URL comes back with, as content_scan_metadata.
	 */
	readonly contentScan = new Map<string, number>();
	/**
	 * Discord's scan of uploaded files, by file name: the attachment flags (explicit 16, gore
	 * 64, self-harm 128) a file uploaded with that name comes back with. `rescan` sets them
	 * later, as Discord does in a Message Update.
	 */
	readonly fileScan = new Map<string, number>();
	/**
	 * The guilds of the test file running now, when several share this fake and its bot
	 * (beginScope); what the waits and the harness's checks look at. Unset: every guild.
	 */
	private scope: Set<string> | undefined;
	/** Shards whose identify gets no READY (the session never starts); for tests that need it. */
	withholdReady = new Set<number>();
	/** The bot's DM channel with each user, by user id. */
	readonly dmChannels = new Map<string, FakeChannel>();
	/** Responses to interactions, keyed by interaction id, in order. */
	readonly interactionResponses = new Map<string, InteractionReply[]>();
	/** Component/modal interactions: the message they were triggered from. */
	interactionMessages = new Map<string, FakeMessage>();
	/** When each interaction was dispatched (for the 3 s initial-response limit). */
	interactionCreatedAt = new Map<string, number>();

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
	/** Messages delivered to the bot and not yet handled, for barrier(). */
	private readonly handling: MessageHandling = new MessageHandling(
		(channelId) => this.gateway.messageCreatePending(channelId),
	);
	/** Other gateway events delivered to the bot and not yet handled, for eventsHandled(). */
	private readonly events = new EventHandling();
	private readonly gateway: Gateway = new Gateway(
		this,
		this.handling,
		this.events,
	);
	private readonly rest = new Rest(this);
	private readonly interactions = new Interactions(this);
	private readonly actions = new Actions(this);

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
		this.names.set(this.applicationId, { kind: "user", name: "bot" });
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
			(req, res) => void this.rest.onHttp(req, res),
		);
		this.wss = new WebSocketServer({
			server: this.server,
			path: "/gateway",
		});
		this.wss.on("connection", (ws) => this.gateway.onConnection(ws));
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

	/** Drops every gateway connection, as a network failure would; the shards reconnect. */
	dropGateway(): void {
		this.gateway.drop();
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
		this.redactTimes = false;
		this.storeInteractionReplies = false;
		this.interactionDeadlineMs = 3000;
		this.latency.set({ restMs: 0, gatewayMs: 0, routes: {} });
		this.external.clear();
		this.contentScan.clear();
	}

	/**
	 * A test file starts on a bot that earlier files used: from now on the waits (waitForBot,
	 * eventsHandled) look only at the guilds it creates, and at what belongs to no guild, so
	 * the earlier files' leftover work (a timer firing in their guilds) doesn't hold them up.
	 */
	beginScope(): void {
		this.scope = new Set();
	}
	/** Whether something of `guildId` (none: a DM or the bot's own) is the running file's. */
	inScope(guildId: string | undefined): boolean {
		return guildId === undefined || !this.scope || this.scope.has(guildId);
	}
	/** The guild of a channel (none: a DM, or a channel the fake doesn't know). */
	guildOfChannel(channelId: string): string | undefined {
		return this.channels.get(channelId)?.guild_id;
	}
	/** The guild a REST call is about, from its route's parameters (none: the bot's own). */
	guildOfCall(call: RecordedCall): string | undefined {
		const { guild, channel, interaction, token } = call.params;
		if (guild !== undefined) return guild;
		if (channel !== undefined) return this.guildOfChannel(channel);
		const id = interaction ?? token?.replace(/^itoken-/, "");
		return id === undefined ? undefined : this.interactions.guildOf(id);
	}

	/**
	 * What a test file changes about how the fake behaves and resetBetweenTests leaves, back
	 * to the defaults: useBot calls it when a file is done with a fake the next file shares.
	 */
	resetBetweenFiles(): void {
		this.resetBetweenTests();
		this.withholdReady.clear();
		this.fileScan.clear();
		this.users.clear();
		this.externalCalls.length = 0;
	}

	// ---------------------------------------------------------------- world

	createUser(username: string, opts: { bot?: boolean } = {}): FakeUser {
		const user = {
			id: snowflake(),
			username,
			discriminator: "0",
			global_name: username,
			avatar: null,
			...(opts.bot ? { bot: true } : {}),
		};
		this.names.set(user.id, { kind: "user", name: username });
		this.users.set(user.id, user);
		return user;
	}

	/** every user createUser made, by id: GET /users finds a banned one there */
	readonly users = new Map<string, FakeUser>();

	/**
	 * Replace snowflakes in any value with stable names (`<user:member>`,
	 * `<channel:general>`, …; unknown ones become `<id>`) so it can be snapshotted.
	 */
	redact<T>(value: T): T {
		const fix = (s: string) =>
			s
				.replace(/\d{17,20}/g, (id) => {
					const n = this.names.get(id);
					const label = (x: FakeName | undefined) =>
						x ? `${x.kind}:${x.name}` : "id";
					// a name can hold an id too (a ticket's channel is named after its member)
					return n
						? `<${label(n).replace(/\d{17,20}/g, (inner) => label(this.names.get(inner)))}>`
						: "<id>";
				})
				// default avatars of new-style (#0) users depend on the user id
				.replace(
					/(cdn\.discordapp\.com\/embed\/avatars\/)\d+\.png/g,
					"$1<n>.png",
				)
				.replace(
					/<t:\d+(:\w)?>/g,
					(stamp, style: string | undefined) =>
						this.redactTimes ? `<t:…${style ?? ""}>` : stamp,
				);
		return JSON.parse(JSON.stringify(value), (_k, v) =>
			typeof v === "string" ? fix(v) : v,
		);
	}

	/**
	 * Create a guild containing the bot, not yet delivered (deliverGuild sends it). The bot's
	 * permissions come from its role, "inter·punct", with `botPermissions`. `id`: a fixed
	 * guild id, for rows seeded before the bot starts (useBot's beforeStart). `botRole:
	 * false`: the bot was added without permissions, so Discord gave it no role and it has
	 * @everyone's.
	 */
	createGuild(
		opts: {
			name?: string;
			owner?: FakeUser;
			botPermissions?: bigint;
			id?: string;
			botRole?: false;
		} = {},
	): FakeGuild {
		const owner = opts.owner ?? this.createUser("owner");
		const guild = new FakeGuild(
			this,
			opts.name ?? "test guild",
			owner,
			opts.id,
		);
		if (opts.botRole === false) guild.addMember(this.botUser);
		else {
			const botRole = guild.addRole(
				"inter·punct",
				opts.botPermissions ?? ALL_PERMISSIONS & ~P.Administrator,
			);
			guild.ownBotRole = botRole;
			guild.addMember(this.botUser, [botRole]);
		}
		this.guilds.set(guild.id, guild);
		this.scope?.add(guild.id);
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
		// roles, unless the message lists them itself
		const mentions = m.mentions.length
			? m.mentions
			: mentionedMembers(m.content, guild);
		const mentionRoles = m.mention_roles.length
			? m.mention_roles
			: mentionedRoles(m.content, guild);
		return {
			...rest,
			components: this.withScan(rest.components),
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

	/** `json` with contentScan's flags on each media item it has a result for, as Discord answers. */
	withScan<T>(json: T): T {
		if (Array.isArray(json)) return json.map((x) => this.withScan(x)) as T;
		if (typeof json !== "object" || json == null) return json;
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(json)) out[k] = this.withScan(v);
		const url = (out as { url?: unknown }).url;
		const flags =
			typeof url === "string" ? this.contentScan.get(url) : undefined;
		if (flags !== undefined) out.content_scan_metadata = { flags };
		return out as T;
	}

	/** MESSAGE_CREATE gateway payload: the message plus channel_type, like real Discord. */
	messageCreateEvent(m: FakeMessage) {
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
			type: MessageType.Default,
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

	/**
	 * Who a stored message pings, by Discord's rules: the users its content mentions that
	 * allowed_mentions lets through (all of them without allowed_mentions), the replied
	 * message's author with `replied_user`, and @everyone / @here. Role pings are left out.
	 */
	pingsOf(m: FakeMessage): { users: string[]; everyone: boolean } {
		const am = this.allowedMentions.get(m.id);
		const allowed = mentionRules(am);
		// a components v2 message mentions in its text displays
		const text = [m.content, ...textDisplays(m.components)].join("\n");
		const users = [...text.matchAll(/<@!?(\d+)>/g)]
			.map((x) => x[1]!)
			.filter(allowed.user);
		const ref = m.message_reference as { message_id: string } | undefined;
		if (m.type === MessageType.Reply && ref && am?.replied_user) {
			const replied = this.messages.get(ref.message_id);
			if (replied) users.push(replied.author.id);
		}
		return {
			users: [...new Set(users)],
			everyone: allowed.everyone && /@(everyone|here)/.test(text),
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
				type: ChannelType.DM,
				position: 0,
				permission_overwrites: [],
				last_message_id: null,
				recipient: user,
			};
			this.dmChannels.set(user.id, ch);
			this.channels.set(ch.id, ch);
			this.names.set(ch.id, { kind: "dm", name: user.username });
		}
		return ch;
	}

	// ---------------------------------------------------------------- interactions (fake-discord/interactions.ts)

	slashCommand(...a: Parameters<Interactions["slashCommand"]>) {
		return this.interactions.slashCommand(...a);
	}
	messageCommand(...a: Parameters<Interactions["messageCommand"]>) {
		return this.interactions.messageCommand(...a);
	}
	userCommand(...a: Parameters<Interactions["userCommand"]>) {
		return this.interactions.userCommand(...a);
	}
	autocomplete(...a: Parameters<Interactions["autocomplete"]>) {
		return this.interactions.autocomplete(...a);
	}
	resolvedFor(...a: Parameters<Interactions["resolvedFor"]>) {
		return this.interactions.resolvedFor(...a);
	}
	clickButton(...a: Parameters<Interactions["clickButton"]>) {
		return this.interactions.clickButton(...a);
	}
	chooseInSelect(...a: Parameters<Interactions["chooseInSelect"]>) {
		return this.interactions.chooseInSelect(...a);
	}
	submitModal(...a: Parameters<Interactions["submitModal"]>) {
		return this.interactions.submitModal(...a);
	}
	submitLabelledModal(...a: Parameters<Interactions["submitLabelledModal"]>) {
		return this.interactions.submitLabelledModal(...a);
	}
	interact(...a: Parameters<Interactions["interact"]>) {
		return this.interactions.interact(...a);
	}
	olderRender(...a: Parameters<Interactions["olderRender"]>) {
		return this.interactions.olderRender(...a);
	}
	waitForInteractionResponse(
		...a: Parameters<Interactions["waitForInteractionResponse"]>
	) {
		return this.interactions.waitForInteractionResponse(...a);
	}
	replyMessage(...a: Parameters<Interactions["replyMessage"]>) {
		return this.interactions.replyMessage(...a);
	}
	/** The fields every interaction has; slash-commands.test.ts builds raw ones from it. */
	private interactionBase(...a: Parameters<Interactions["interactionBase"]>) {
		return this.interactions.interactionBase(...a);
	}
	storeReply(...a: Parameters<Interactions["storeReply"]>) {
		return this.interactions.storeReply(...a);
	}
	interactionChannelId(...a: Parameters<Interactions["channelIdOf"]>) {
		return this.interactions.channelIdOf(...a);
	}

	// ---------------------------------------------------------------- what happens on Discord (fake-discord/actions.ts)

	userSends(...a: Parameters<Actions["userSends"]>) {
		return this.actions.userSends(...a);
	}
	existingMessage(...a: Parameters<Actions["existingMessage"]>) {
		return this.actions.existingMessage(...a);
	}
	botMessageWith(...a: Parameters<Actions["botMessageWith"]>) {
		return this.actions.botMessageWith(...a);
	}
	webhookSends(...a: Parameters<Actions["webhookSends"]>) {
		return this.actions.webhookSends(...a);
	}
	userDeletes(...a: Parameters<Actions["userDeletes"]>) {
		return this.actions.userDeletes(...a);
	}
	userPins(...a: Parameters<Actions["userPins"]>) {
		return this.actions.userPins(...a);
	}
	addEmoji(...a: Parameters<Actions["addEmoji"]>) {
		return this.actions.addEmoji(...a);
	}
	sendEmojis(...a: Parameters<Actions["sendEmojis"]>) {
		return this.actions.sendEmojis(...a);
	}
	userReacts(...a: Parameters<Actions["userReacts"]>) {
		return this.actions.userReacts(...a);
	}
	userUnreacts(...a: Parameters<Actions["userUnreacts"]>) {
		return this.actions.userUnreacts(...a);
	}
	userDeletesChannel(...a: Parameters<Actions["userDeletesChannel"]>) {
		return this.actions.userDeletesChannel(...a);
	}
	memberLeaves(...a: Parameters<Actions["memberLeaves"]>) {
		return this.actions.memberLeaves(...a);
	}
	botRemovedFromGuild(...a: Parameters<Actions["botRemovedFromGuild"]>) {
		return this.actions.botRemovedFromGuild(...a);
	}
	botRemovedDuringGap(...a: Parameters<Actions["botRemovedDuringGap"]>) {
		return this.actions.botRemovedDuringGap(...a);
	}
	botRejoinsGuild(...a: Parameters<Actions["botRejoinsGuild"]>) {
		return this.actions.botRejoinsGuild(...a);
	}
	spuriousGuildDelete(...a: Parameters<Actions["spuriousGuildDelete"]>) {
		return this.actions.spuriousGuildDelete(...a);
	}
	guildOutage(...a: Parameters<Actions["guildOutage"]>) {
		return this.actions.guildOutage(...a);
	}

	// ---------------------------------------------------------------- looking at the world; pings

	/** A live (non-deleted) channel in a guild, by name. */
	channelNamed(guild: FakeGuild, name: string): FakeChannel | undefined {
		return guild.channels.find(
			(c) => c.name === name && this.channels.has(c.id),
		);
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

	// ---------------------------------------------------------------- waiting (fake-discord/waiting.ts)

	/** A position in the call log. Pass it as `after` to only see calls made from now on. */
	mark(): number {
		return this.calls.length;
	}
	/** Wait for a REST call matching `pred` (including ones already made since `after`, a mark()). */
	waitForCall(
		pred: (c: RecordedCall) => boolean,
		opts: { timeout?: number; after?: number } = {},
	): Promise<RecordedCall> {
		return waitForCall(this, pred, opts);
	}
	/** Bot posts a message in `channel` (optionally whose content or text matches). */
	waitForBotMessage(
		channel: FakeChannel,
		opts: BotMessageOptions = {},
	): Promise<RecordedCall> {
		return waitForBotMessage(this, channel, opts);
	}
	/** Calls made since `after` (a mark()). */
	callsSince(
		after: number,
		filter: (c: RecordedCall) => boolean = () => true,
	): RecordedCall[] {
		return this.calls.slice(after).filter(filter);
	}

	/** The bot finished handling a message (its messageHandled event, sim/start-bot.ts). */
	messageHandled(channelId: string, messageId: string): void {
		this.handling.handled(channelId, messageId);
	}
	/**
	 * Waits until the bot has handled every message delivered to `channel`, including the
	 * ones it sent there while handling them: their hooks and commands have finished, with
	 * whatever they sent. Instead of a sleep after a message whose effect is that nothing
	 * happens. It covers every message hook (autodelete and autopublish's background one too)
	 * and the command (src/bot/dispatcher.ts).
	 */
	barrier(channel: { id: string }, timeout = 10_000): Promise<void> {
		return this.handling.barrier(channel, timeout);
	}

	/**
	 * Whether the bot has something of what happened left to do: an event waiting to go out
	 * to it, a message or gateway event it hasn't finished handling, or a REST call in
	 * flight (waitForBot). Only the running file's guilds count, and what belongs to none
	 * (beginScope).
	 */
	botBusy(): boolean {
		const inScope = (guildId: string | undefined) => this.inScope(guildId);
		return (
			this.gateway.pending(inScope) ||
			!this.handling.idle((channelId) =>
				inScope(this.guildOfChannel(channelId)),
			) ||
			!this.events.idle(inScope) ||
			this.rest.busy((call) => inScope(this.guildOfCall(call)))
		);
	}

	/** The bot finished handling a gateway event (its gatewayEventHandled event). */
	gatewayEventHandled(seq: number): void {
		this.events.handled(seq);
	}
	/**
	 * Waits until the bot has handled every gateway event other than MESSAGE_CREATE
	 * dispatched so far (a role, channel, member or reaction change): their handlers have run
	 * and the work they started in the background has finished. Instead of a sleep after
	 * such a change. Messages have barrier(). Only the running file's guilds' events count
	 * (beginScope).
	 */
	eventsHandled(timeout = 10_000): Promise<void> {
		this.gateway.flush();
		return this.events.settled(timeout, (guildId) => this.inScope(guildId));
	}

	// ---------------------------------------------------------------- gateway (fake-discord/gateway.ts)

	/** The shard id of each open, identified gateway socket. */
	connectedShards(): number[] {
		return this.gateway.connectedShards();
	}
	/** Sends a gateway event now, after any dispatchSoon events still waiting. */
	dispatch(t: string, d: unknown): void {
		this.gateway.dispatch(t, d);
	}
	/** Sends a gateway event on the next tick: the echo of a REST action (Gateway.dispatchSoon). */
	dispatchSoon(t: string, d: unknown): void {
		this.gateway.dispatchSoon(t, d);
	}

	// ---------------------------------------------------------------- REST

	/**
	 * Answers a route of the bot's route table (src/edge-protocol/discord-routes.ts), so the fake
	 * can't answer a route the bot may not call. A test checks it answers every one
	 * (tests/unit/sim/fake-discord/fake-routes.test.ts).
	 */
	route<K extends RouteKey>(
		key: K,
		handler: RouteHandler<RouteParams<K>>,
	): void {
		this.rest.addRoute(key, handler);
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
		this.rest.addRoute(key, handler);
	}

	/** The route keys answered, in the order they're matched. */
	answeredRoutes(): FakeRoute[] {
		return this.rest.answeredRoutes();
	}

	/** Edit a stored message (REST edit or interaction update) and send MESSAGE_UPDATE. */
	applyEdit(msg: FakeMessage, body: SentJson) {
		checkMessageBody(body, msg);
		if (body.content !== undefined) msg.content = body.content ?? "";
		if (body.allowed_mentions)
			this.allowedMentions.set(msg.id, body.allowed_mentions);
		if (body.embeds !== undefined) msg.embeds = body.embeds ?? [];
		if (body.components !== undefined) msg.components = body.components;
		if ((body.flags ?? 0) & MessageFlags.IsComponentsV2)
			msg.flags |= MessageFlags.IsComponentsV2;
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
			const flags = this.fileScan.get(f.filename);
			return {
				id,
				filename: f.filename,
				size: f.content.length,
				url,
				proxy_url: url,
				...(flags ? { flags } : {}),
			};
		});
	}

	/**
	 * Discord's scan marks the message's attachment named `filename` (as `fileScan` says,
	 * later): its flags change and a MESSAGE_UPDATE is sent.
	 */
	rescan(msg: FakeMessage, filename: string, flags: number): void {
		const a = msg.attachments.find((x) => x.filename === filename);
		if (!a) throw new Error(`no attachment ${filename}`);
		a.flags = (a.flags ?? 0) | flags;
		this.dispatchSoon("MESSAGE_UPDATE", this.messageToApi(msg));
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

	// helpers that throw Discord's errors

	channelOr404(id: string): FakeChannel {
		const c = this.channels.get(id);
		if (!c)
			throw new DiscordError(404, Code.UnknownChannel, "Unknown Channel");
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
			throw new DiscordError(404, Code.UnknownMessage, "Unknown Message");
		return m;
	}
	requirePerm(channel: FakeChannel, perm: bigint): void {
		if (!channel.guild_id) return; // DM
		const guild = this.guilds.get(channel.guild_id)!;
		const perms = guild.permissionsFor(this.botUser.id, channel);
		if (!(perms & P.ViewChannel))
			throw new DiscordError(403, Code.MissingAccess, "Missing Access");
		if ((perms & perm) !== perm)
			throw new DiscordError(
				403,
				Code.MissingPermissions,
				"Missing Permissions",
			);
	}

	guildOr404(id: string): FakeGuild {
		const g = this.guilds.get(id);
		if (!g) throw new DiscordError(404, Code.UnknownGuild, "Unknown Guild");
		return g;
	}
}

/** The guild's members the text mentions, once each, as a message's `mentions` lists them. */
function mentionedMembers(text: string, guild: FakeGuild | undefined) {
	const ids = new Set([...text.matchAll(/<@!?(\d+)>/g)].map((x) => x[1]!));
	return [...ids]
		.map((id) => guild?.members.get(id))
		.filter((member) => member !== undefined)
		.map((member) => ({
			...member.user,
			member: { ...memberToApi(member), user: undefined },
		}));
}

/** The guild's roles the text mentions, as a message's `mention_roles` lists them. */
function mentionedRoles(text: string, guild: FakeGuild | undefined): string[] {
	return [...text.matchAll(/<@&(\d+)>/g)]
		.map((x) => x[1]!)
		.filter((id) => guild?.roles.some((r) => r.id === id));
}
