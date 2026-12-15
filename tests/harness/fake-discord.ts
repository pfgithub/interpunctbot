// A minimal fake Discord: REST over HTTP + gateway over WebSocket.
//
// The bot under test runs as a real child process behind the edge, whose
// DISCORD_API_URL points here. Tests drive it by dispatching gateway events and
// assert on the REST calls it makes. Nothing here knows which Discord library the
// bot uses: only the protocol.
//
// Any REST route that isn't implemented is answered with an error AND recorded
// in `unhandled`; `useBot` fails the test if any are left at its end.
// Implement routes as the bot turns out to need them.

import { EventEmitter } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, WebSocket } from "ws";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { Latency } from "./latency.ts";

export { P as Perm };

const DISCORD_EPOCH = 1420070400000n;
let snowflakeCounter = 0n;
export function snowflake(at: number = Date.now()): string {
	const ms = BigInt(at) - DISCORD_EPOCH;
	snowflakeCounter = (snowflakeCounter + 1n) & 0xfffn;
	return ((ms << 22n) | (1n << 17n) | snowflakeCounter).toString();
}

/** The shard a guild's events go to (Discord's formula). */
export function shardOf(guildId: string, shardCount: number): number {
	return Number((BigInt(guildId) >> 22n) % BigInt(shardCount));
}

export const ALL_PERMISSIONS = Object.values(P).reduce((a, b) => a | b, 0n);
/** Roughly what a freshly invited bot / @everyone role gets. */
export const DEFAULT_EVERYONE =
	P.ViewChannel |
	P.SendMessages |
	P.ReadMessageHistory |
	P.AddReactions |
	P.EmbedLinks |
	P.AttachFiles |
	P.UseExternalEmojis |
	P.CreateInstantInvite |
	P.ChangeNickname;

export type FakeUser = {
	id: string;
	username: string;
	discriminator: string;
	global_name: string | null;
	avatar: null;
	bot?: boolean;
};
export type FakeRole = {
	id: string;
	name: string;
	permissions: bigint;
	position: number;
	/** anyone may @mention it */ mentionable?: boolean;
	/** an integration's role (a bot's own, the booster role) */ managed?: boolean;
};
export type FakeOverwrite = {
	id: string;
	type: 0 | 1;
	allow: bigint;
	deny: bigint;
};
export type FakeChannel = {
	id: string;
	guild_id: string;
	name: string;
	type: number;
	position: number;
	permission_overwrites: FakeOverwrite[];
	last_message_id: string | null;
};
export type FakeMember = {
	user: FakeUser;
	roles: string[];
	joined_at: string;
	/** the server nickname */
	nick?: string;
};
export type FakeMessage = {
	id: string;
	channel_id: string;
	guild_id?: string;
	author: FakeUser;
	interaction?: unknown;
	/** set on an interaction reply stored as a message (storeInteractionReplies) */
	interaction_metadata?: unknown;
	poll?: unknown;
	content: string;
	webhook_id?: string;
	type: number;
	pinned: boolean;
	timestamp: string;
	edited_timestamp: string | null;
	embeds: unknown[];
	attachments: unknown[];
	components: unknown[];
	mentions: unknown[];
	mention_roles: string[];
	reactions: { emoji: string; user_ids: string[] }[];
	flags: number;
	message_reference?: unknown;
	deleted: boolean;
};

export type RecordedCall = {
	method: string;
	/** e.g. "/channels/123/messages" (without the /api/v10 prefix) */
	path: string;
	/** e.g. "POST /channels/:channel_id/messages" */
	route: string;
	params: Record<string, string>;
	query: Record<string, string>;
	body: any;
	/** the Authorization header the request came with */
	authorization?: string;
	/** X-Audit-Log-Reason, decoded */
	auditLogReason?: string;
	status: number;
	/** wall-clock ms, for timing assertions */
	at: number;
	/** position in `calls`; compare against mark() for ordering */
	index: number;
};

type RouteResult = { status: number; body?: unknown };
/** The `:name` segments of a route template, as an object of strings. */
type RouteParams<T extends string> =
	T extends `${string}:${infer K}/${infer Rest}`
		? { [k in K]: string } & RouteParams<Rest>
		: T extends `${string}:${infer K}`
			? { [k in K]: string }
			: unknown;
type RouteHandler<P = Record<string, string>> = (ctx: {
	params: P;
	query: Record<string, string>;
	body: any;
}) => RouteResult | Promise<RouteResult>;

/** A bot message whose effective allowed_mentions would ping @everyone/@here or a role. */
export type RecordedPing = {
	route: string;
	mentions: string[];
	content: string;
	allowed_mentions: unknown;
};

/**
 * What a message would ping, by Discord's rules: no `allowed_mentions` means
 * parse everything in the content; otherwise only the `parse` types plus the
 * listed `roles` ids. (User pings are not tracked.)
 */
export function effectivePings(body: any): string[] {
	if (!body || typeof body.content !== "string") return [];
	const content: string = body.content;
	const am = body.allowed_mentions;
	const parse: string[] =
		am == null ? ["everyone", "roles", "users"] : (am.parse ?? []);
	const res: string[] = [];
	for (const m of content.matchAll(/@(everyone|here)/g)) {
		if (parse.includes("everyone")) res.push("@" + m[1]);
	}
	for (const m of content.matchAll(/<@&(\d+)>/g)) {
		if (parse.includes("roles") || (am?.roles ?? []).includes(m[1]))
			res.push(`<@&${m[1]}>`);
	}
	return res;
}

class DiscordError extends Error {
	constructor(
		public status: number,
		public code: number,
		message: string,
	) {
		super(message);
	}
}

const EPHEMERAL = 1 << 6;
/** A deferred interaction reply still "thinking". */
const LOADING = 1 << 7;

/** Routes that create or edit a message as the bot (checked by checkPings). */
const MESSAGE_ROUTES = new Set([
	"POST /channels/:channel_id/messages",
	"PATCH /channels/:channel_id/messages/:message_id",
	"POST /interactions/:interaction_id/:token/callback",
	"PATCH /webhooks/:app/:token/messages/@original",
	"POST /webhooks/:app/:token",
	"PATCH /webhooks/:app/:token/messages/:message_id",
]);

export class FakeGuild {
	readonly id: string;
	readonly channels: FakeChannel[] = [];
	readonly roles: FakeRole[] = [];
	readonly members = new Map<string, FakeMember>();
	/** Set once the bot has been sent GUILD_CREATE; later changes are sent as events. */
	delivered = false;
	/** In an outage (guildOutage): a new session's READY lists it, but no GUILD_CREATE follows. */
	unavailable = false;

	constructor(
		readonly discord: FakeDiscord,
		public name: string,
		readonly owner: FakeUser,
		id?: string,
	) {
		this.id = id ?? snowflake();
		discord.names.set(this.id, `guild:${name}`);
		this.roles.push({
			id: this.id,
			name: "@everyone",
			permissions: DEFAULT_EVERYONE,
			position: 0,
		});
		this.addMember(owner);
	}

	/** The guild's system channel (where Discord posts joins); set before delivery. */
	systemChannelId: string | null = null;

	get ownerId(): string {
		return this.owner.id;
	}

	get everyone(): FakeRole {
		// pushed by the constructor
		return this.roles[0]!;
	}

	addRole(name: string, permissions: bigint = 0n): FakeRole {
		const role = {
			id: snowflake(),
			name,
			permissions,
			position: this.roles.length,
		};
		this.roles.push(role);
		this.discord.names.set(role.id, `role:${name}`);
		if (this.delivered)
			this.discord.dispatch("GUILD_ROLE_CREATE", {
				guild_id: this.id,
				role: roleToApi(role),
			});
		return role;
	}

	/** Allow anyone to @mention the role (or not); GUILD_ROLE_UPDATE once delivered. */
	setRoleMentionable(role: FakeRole, mentionable: boolean): void {
		role.mentionable = mentionable;
		if (this.delivered)
			this.discord.dispatch("GUILD_ROLE_UPDATE", {
				guild_id: this.id,
				role: roleToApi(role),
			});
	}

	setRolePermissions(role: FakeRole, permissions: bigint): void {
		role.permissions = permissions;
		if (this.delivered)
			this.discord.dispatch("GUILD_ROLE_UPDATE", {
				guild_id: this.id,
				role: roleToApi(role),
			});
	}

	/** `id`: a fixed id, for rows seeded before the bot starts (useBot's beforeStart). */
	addChannel(
		name: string,
		opts: {
			overwrites?: FakeOverwrite[];
			type?: number;
			parent_id?: string;
			topic?: string;
			id?: string;
		} = {},
	): FakeChannel {
		const channel: FakeChannel = {
			id: opts.id ?? snowflake(),
			guild_id: this.id,
			name,
			type: opts.type ?? 0,
			position: this.channels.length,
			permission_overwrites: opts.overwrites ?? [],
			last_message_id: null,
			// set before CHANNEL_CREATE goes out, so the event carries them
			...(opts.parent_id ? { parent_id: opts.parent_id } : {}),
			...(opts.topic ? { topic: opts.topic } : {}),
		};
		this.channels.push(channel);
		this.discord.channels.set(channel.id, channel);
		this.discord.names.set(channel.id, `channel:${name}`);
		if (this.delivered)
			this.discord.dispatch("CHANNEL_CREATE", channelToApi(channel));
		return channel;
	}

	/** A member changes a channel's permissions in Discord's own settings (CHANNEL_UPDATE). */
	setOverwrites(channel: FakeChannel, overwrites: FakeOverwrite[]): void {
		channel.permission_overwrites = overwrites;
		if (this.delivered)
			this.discord.dispatch("CHANNEL_UPDATE", channelToApi(channel));
	}

	/** Adds a member. After delivery this is a user joining (GUILD_MEMBER_ADD). */
	addMember(user: FakeUser, roles: FakeRole[] = []): FakeMember {
		const member = {
			user,
			roles: roles.map((r) => r.id),
			joined_at: new Date().toISOString(),
		};
		this.members.set(user.id, member);
		if (this.delivered)
			this.discord.dispatch("GUILD_MEMBER_ADD", {
				guild_id: this.id,
				...memberToApi(member),
			});
		return member;
	}

	/** Position of the user's highest role (0 = only @everyone). */
	highestRolePosition(userId: string): number {
		const m = this.members.get(userId);
		if (!m) return 0;
		return Math.max(
			0,
			...m.roles.map(
				(rid) => this.roles.find((r) => r.id === rid)?.position ?? 0,
			),
		);
	}

	/** Discord's permission algorithm: base guild perms, then channel overwrites. */
	permissionsFor(userId: string, channel?: FakeChannel): bigint {
		if (userId === this.ownerId) return ALL_PERMISSIONS;
		const member = this.members.get(userId);
		if (!member) return 0n;
		let perms = this.everyone.permissions;
		for (const rid of member.roles)
			perms |= this.roles.find((r) => r.id === rid)?.permissions ?? 0n;
		if (perms & P.Administrator) return ALL_PERMISSIONS;
		if (!channel) return perms;
		const ow = channel.permission_overwrites;
		const apply = (o?: FakeOverwrite) => {
			if (o) perms = (perms & ~o.deny) | o.allow;
		};
		apply(ow.find((o) => o.id === this.id));
		let allow = 0n,
			deny = 0n;
		for (const o of ow) {
			if (
				o.type === 0 &&
				o.id !== this.id &&
				member.roles.includes(o.id)
			) {
				allow |= o.allow;
				deny |= o.deny;
			}
		}
		perms = (perms & ~deny) | allow;
		apply(ow.find((o) => o.type === 1 && o.id === userId));
		return perms;
	}

	toGatewayPayload(): unknown {
		return {
			id: this.id,
			name: this.name,
			icon: null,
			splash: null,
			discovery_splash: null,
			banner: null,
			description: null,
			owner_id: this.ownerId,
			afk_channel_id: null,
			afk_timeout: 300,
			verification_level: 0,
			default_message_notifications: 0,
			explicit_content_filter: 0,
			mfa_level: 0,
			nsfw_level: 0,
			premium_tier: 0,
			premium_progress_bar_enabled: false,
			application_id: null,
			system_channel_id: this.systemChannelId,
			system_channel_flags: 0,
			rules_channel_id: null,
			public_updates_channel_id: null,
			vanity_url_code: null,
			preferred_locale: "en-US",
			features: [],
			emojis: ((this as any).emojis ?? []).map(emojiToApi),
			stickers: [],
			roles: this.roles.map(roleToApi),
			joined_at: new Date().toISOString(),
			large: false,
			unavailable: false,
			member_count: this.members.size,
			members: [...this.members.values()].map(memberToApi),
			channels: this.channels.map((c) => channelToApi(c, false)),
			threads: [],
			presences: [],
			voice_states: [],
			stage_instances: [],
			guild_scheduled_events: [],
		};
	}
}

function pickChannelExtras(c: FakeChannel): Record<string, unknown> {
	const x = c as any;
	return {
		...(x.rate_limit_per_user !== undefined
			? { rate_limit_per_user: x.rate_limit_per_user }
			: {}),
		...(x.topic !== undefined ? { topic: x.topic } : {}),
		...(x.parent_id !== undefined ? { parent_id: x.parent_id } : {}),
	};
}

// quickrank/settings: custom emoji payload
function emojiToApi(e: { id: string; name: string; roles: string[] }) {
	return {
		id: e.id,
		name: e.name,
		roles: e.roles,
		require_colons: true,
		managed: false,
		animated: false,
		available: true,
	};
}

function roleToApi(r: FakeRole) {
	return {
		id: r.id,
		name: r.name,
		color: 0,
		colors: {
			primary_color: 0,
			secondary_color: null,
			tertiary_color: null,
		},
		hoist: false,
		icon: null,
		unicode_emoji: null,
		position: r.position,
		permissions: r.permissions.toString(),
		managed: r.managed ?? false,
		mentionable: r.mentionable ?? false,
		flags: 0,
	};
}
function memberToApi(m: FakeMember) {
	return {
		user: m.user,
		nick: m.nick ?? null,
		avatar: null,
		roles: m.roles,
		joined_at: m.joined_at,
		premium_since: null,
		deaf: false,
		mute: false,
		flags: 0,
		pending: false,
	};
}
function channelToApi(
	c: FakeChannel,
	withGuild = true,
): Record<string, unknown> {
	if (c.type === 1)
		return {
			id: c.id,
			type: 1,
			last_message_id: c.last_message_id,
			recipients: [(c as any).recipient],
		};
	return {
		id: c.id,
		type: c.type,
		...(withGuild ? { guild_id: c.guild_id } : {}),
		name: c.name,
		position: c.position,
		parent_id: null,
		topic: null,
		nsfw: false,
		rate_limit_per_user: 0,
		last_message_id: c.last_message_id,
		permission_overwrites: c.permission_overwrites.map((o) => ({
			id: o.id,
			type: o.type,
			allow: o.allow.toString(),
			deny: o.deny.toString(),
		})),
		...pickChannelExtras(c),
	};
}

/** Routes whose answers wait until released (FakeDiscord.heldResponses). */
export class HeldResponses {
	private held = new Map<string, { done: Promise<void>; release(): void }>();
	/** Holds the route's answers until the returned function runs (or clear()). */
	hold(route: string): () => void {
		this.held.get(route)?.release();
		let release!: () => void;
		const done = new Promise<void>((r) => (release = r));
		this.held.set(route, { done, release });
		return release;
	}
	/** Waits while the route is held. */
	async wait(route: string): Promise<void> {
		await this.held.get(route)?.done;
	}
	/** Releases every held route. */
	clear(): void {
		for (const h of this.held.values()) h.release();
		this.held.clear();
	}
}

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
		route: string;
		interaction: string;
		code: number;
		message: string;
	}[] = [];
	/** Discord's limit for the initial interaction response. */
	interactionDeadlineMs = 3000;
	/**
	 * Slow Discord: route template (e.g. "PUT /guilds/:guild_id/members/:user_id/roles/:role_id")
	 * -> milliseconds to wait before handling it. useBot() clears it after each test.
	 */
	readonly slowRoutes = new Map<string, number>();
	/**
	 * Refused calls: route template -> how many of the next calls to it Discord refuses with
	 * 400 Invalid Form Body (code 50035), as for a body it doesn't take. useBot() clears it.
	 */
	readonly refuseRoutes = new Map<string, number>();
	/**
	 * Slow answers: route template -> milliseconds between handling the request (it's recorded
	 * and visible to the test) and sending the HTTP response to the bot. Lets a test act while
	 * the bot is still waiting for Discord's answer. useBot() clears it after each test.
	 */
	readonly slowResponses = new Map<string, number>();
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
	lastIdentify: any = null;

	private server!: http.Server;
	private wss!: WebSocketServer;
	/** connected, identified gateway sockets and their [shard id, shard count] */
	private sockets = new Map<WebSocket, [number, number]>();
	/** what GET /gateway/bot recommends */
	recommendedShards = 1;
	/** every IDENTIFY so far (shard ids, intents, token) */
	readonly identifies: any[] = [];
	private seq = 0;
	readonly registeredCommands = new Map<string, any>();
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
		this.installRoutes();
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

	private messageToApi(m: FakeMessage, withMember = true) {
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

	private createMessage(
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
	readonly interactionResponses = new Map<string, any[]>();
	/** Component/modal interactions: the message they were triggered from. */
	private interactionMessages = new Map<string, FakeMessage>();
	/** When each interaction was dispatched (for the 3 s initial-response limit). */
	private interactionCreatedAt = new Map<string, number>();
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
	private allowedMentions = new Map<string, any>();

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
					parse.includes("users") ||
					((am?.users ?? []) as string[]).includes(id),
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
			};
			(ch as any).recipient = user;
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
	): Promise<any> {
		const nth = opts.nth ?? 0;
		const deadline = Date.now() + (opts.timeout ?? 10_000);
		while (Date.now() < deadline) {
			const r = this.interactionResponses.get(interaction.id) ?? [];
			if (r.length > nth) return r[nth];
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
		const find = (list: any[]): any =>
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
		const select = find(shown.components as any[]);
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
	addEmoji(
		guild: FakeGuild,
		name: string,
	): { id: string; name: string; roles: string[] } {
		const g = guild as any;
		g.emojis ??= [];
		const emoji = { id: snowflake(), name, roles: [] as string[] };
		g.emojis.push(emoji);
		this.names.set(emoji.id, `emoji:${name}`);
		this.sendEmojis(guild);
		return emoji;
	}
	/** quickrank/settings: GUILD_EMOJIS_UPDATE with the guild's current emojis (no-op before delivery). */
	sendEmojis(guild: FakeGuild): void {
		if (!guild.delivered) return;
		this.dispatch("GUILD_EMOJIS_UPDATE", {
			guild_id: guild.id,
			emojis: ((guild as any).emojis ?? []).map(emojiToApi),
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
	private checkPings(route: string, body: any): void {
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
				c.route === "POST /channels/:channel_id/messages" &&
				c.params.channel_id === channel.id &&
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
	private dispatchSoon(t: string, d: unknown): void {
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
		const guildId =
			(d as any)?.guild_id ??
			(t.startsWith("GUILD_") && typeof (d as any)?.id === "string"
				? (d as any).id
				: undefined);
		for (const [ws, [shard, count]] of this.sockets) {
			if ((guildId ? shardOf(guildId, count) : 0) === shard)
				this.latency.gateway(() => ws.send(text));
		}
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

	private route<T extends string>(
		method: string,
		template: T,
		handler: RouteHandler<RouteParams<T>>,
	): void {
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
		const chunks: Buffer[] = [];
		for await (const c of req) chunks.push(c as Buffer);
		const rawBuf = Buffer.concat(chunks);
		const raw = rawBuf.toString("utf8");
		let body: any = undefined;
		if (raw) {
			const ct = req.headers["content-type"] ?? "";
			if (ct.includes("application/json")) {
				body = JSON.parse(raw);
			} else if (ct.includes("multipart/form-data")) {
				// file uploads: payload_json + files[n]. Files are kept as text in body._files.
				const form = await new Response(rawBuf, {
					headers: { "content-type": ct },
					// eslint-disable-next-line @typescript-eslint/no-deprecated -- enough for the fake's uploads
				}).formData();
				const payload = form.get("payload_json");
				body = JSON.parse(typeof payload === "string" ? payload : "{}");
				body._files = [];
				for (const [field, value] of form.entries()) {
					if (field === "payload_json" || typeof value === "string")
						continue;
					body._files.push({
						field,
						filename: value.name,
						content: await value.text(),
					});
				}
			} else {
				body = { _raw: raw, _contentType: ct };
			}
		}
		if (url.pathname.startsWith("/__external/")) {
			// stubbed third-party HTTP (see no-network.cjs)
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
						([k]) =>
							k.endsWith("*") && key.startsWith(k.slice(0, -1)),
					)
					.sort(([a], [b]) => b.length - a.length)[0]?.[1];
			if (!stub)
				this.unhandled.push({
					method: req.method ?? "GET",
					path: "https://" + key,
					route: "EXTERNAL " + key,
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
			return;
		}
		// @discordjs/rest 2 sends "@original"/"@me" percent-encoded; Discord accepts both
		const path = url.pathname
			.replace(/^\/api(\/v\d+)?/, "")
			.replace(/%40/gi, "@");
		const query = Object.fromEntries(url.searchParams);
		const method = req.method ?? "GET";

		const call: RecordedCall = {
			method,
			path,
			route: `${method} ${path}`,
			params: {},
			query,
			body,
			status: 0,
			at: Date.now(),
			index: -1,
			authorization: req.headers.authorization,
			auditLogReason:
				req.headers["x-audit-log-reason"] === undefined
					? undefined
					: decodeURIComponent(
							String(req.headers["x-audit-log-reason"]),
						),
		};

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
			const m = match.regex.exec(path)!;
			match.keys.forEach(
				(k, i) => (call.params[k] = decodeURIComponent(m[i + 1]!)),
			);
			call.route = `${method} ${match.template}`;
			const delay =
				(this.slowRoutes.get(call.route) ?? 0) +
				this.latency.rest(call.route);
			if (delay) await new Promise((r) => setTimeout(r, delay));
			try {
				const refuse = this.refuseRoutes.get(call.route) ?? 0;
				if (refuse > 0) {
					this.refuseRoutes.set(call.route, refuse - 1);
					throw new DiscordError(
						400,
						50035,
						"Invalid Form Body: refused by the test",
					);
				}
				if (MESSAGE_ROUTES.has(call.route)) {
					// interaction callbacks carry the message in `data` (types 4 and 7)
					const msgBody = call.route.endsWith("/callback")
						? [4, 7].includes(body?.type)
							? body.data
							: undefined
						: body;
					this.checkPings(call.route, msgBody);
				}
				result = await match.handler({
					params: call.params,
					query,
					body,
				});
			} catch (e) {
				if (e instanceof DiscordError) {
					result = {
						status: e.status,
						body: { message: e.message, code: e.code },
					};
				} else {
					result = {
						status: 500,
						body: {
							message:
								"fake-discord: handler crashed: " + String(e),
							code: 0,
						},
					};
					this.unhandled.push(call);
				}
			}
		}

		call.status = result.status;
		call.index = this.calls.length;
		this.calls.push(call);
		this.emit("call", call);
		const answerDelay = this.slowResponses.get(call.route);
		if (answerDelay) await new Promise((r) => setTimeout(r, answerDelay));
		await this.heldResponses.wait(call.route);
		const json =
			result.body === undefined ? "" : JSON.stringify(result.body);
		res.writeHead(result.status, {
			...(json ? { "content-type": "application/json" } : {}),
		});
		res.end(json);
	}

	/**
	 * Discord's rules for a message body (resources/message.mdx, components/reference.mdx):
	 * a components v2 message (flag 1 << 15) has no content, embeds or poll and at most 40
	 * components; a legacy one at most 5 rows. On an edit (`existing`), the v2 flag can be
	 * set, when the edit clears the content (null) and embeds ([]) the message has, but
	 * never removed, and a v2 message gets no content or embeds. Throws Discord's 400.
	 */
	private checkMessageBody(body: any, existing?: FakeMessage) {
		const V2 = 1 << 15;
		const invalid = (why: string): never => {
			throw new DiscordError(400, 50035, "Invalid Form Body: " + why);
		};
		const hasContent = body?.content != null && body.content !== "";
		const hasEmbeds = Array.isArray(body?.embeds) && body.embeds.length > 0;
		const setsV2 = ((body?.flags ?? 0) & V2) !== 0;
		const v2 = existing ? (existing.flags & V2) !== 0 || setsV2 : setsV2;
		if (existing && existing.flags & V2 && body?.flags != null && !setsV2)
			invalid("IS_COMPONENTS_V2 can't be removed");
		if (v2 && (hasContent || hasEmbeds || body?.poll != null))
			invalid("a components v2 message has no content, embeds or poll");
		if (existing && !(existing.flags & V2) && setsV2) {
			// JSON has no undefined: the key must be there, as null
			if (
				existing.content !== "" &&
				!("content" in body && body.content == null)
			)
				invalid("setting IS_COMPONENTS_V2 needs content: null");
			if (existing.embeds.length > 0 && !Array.isArray(body.embeds))
				invalid("setting IS_COMPONENTS_V2 needs embeds: []");
		}
		this.checkLimits(body, invalid);
		const components: any[] | undefined = body?.components;
		if (!components) return;
		if (!v2 && components.length > 5) invalid("more than 5 action rows");
		const count = (list: any[]): number =>
			list.reduce(
				(n, c) =>
					n +
					1 +
					(c.components ? count(c.components) : 0) +
					(c.accessory ? 1 : 0),
				0,
			);
		if (v2 && count(components) > 40) invalid("more than 40 components");
		if (!v2 && components.some((c) => c.type !== 1))
			invalid("components v2 types need IS_COMPONENTS_V2");
	}

	/**
	 * Discord's length and count limits on a message body (resources/message.mdx "Embed
	 * Limits", components/reference.mdx): content, embeds, and every button and select
	 * however deep (action rows, sections, containers).
	 */
	private checkLimits(body: any, invalid: (why: string) => never) {
		const over = (what: string, value: unknown, max: number) => {
			if (typeof value === "string" && value.length > max)
				invalid(`${what}: Must be ${max} or fewer in length.`);
		};
		over("content", body?.content, 2000);
		const embeds: any[] = Array.isArray(body?.embeds) ? body.embeds : [];
		if (embeds.length > 10) invalid("embeds: more than 10");
		let total = 0;
		const count = (what: string, value: unknown, max: number) => {
			over(what, value, max);
			if (typeof value === "string") total += value.length;
		};
		for (const e of embeds) {
			count("embed title", e.title, 256);
			count("embed description", e.description, 4096);
			count("embed footer", e.footer?.text, 2048);
			count("embed author", e.author?.name, 256);
			if ((e.fields?.length ?? 0) > 25)
				invalid("embed: more than 25 fields");
			for (const f of e.fields ?? []) {
				count("embed field name", f.name, 256);
				count("embed field value", f.value, 1024);
			}
		}
		if (total > 6000) invalid("embeds: more than 6000 characters in all");
		const walk = (list: any[] | undefined) => {
			for (const c of list ?? []) {
				over("custom_id", c.custom_id, 100);
				if (c.type === 1) {
					const n = c.components?.length ?? 0;
					if (n > 5) invalid("action row: more than 5 components");
					if (n > 1 && c.components.some((x: any) => x.type !== 2))
						invalid(
							"action row: a select menu is alone in its row",
						);
				}
				if (c.type === 2) over("button label", c.label, 80);
				if (c.type >= 3 && c.type <= 8) {
					over("select placeholder", c.placeholder, 150);
					if ((c.options?.length ?? 0) > 25)
						invalid("select: more than 25 options");
					for (const o of c.options ?? []) {
						over("select option label", o.label, 100);
						over("select option value", o.value, 100);
						over("select option description", o.description, 100);
					}
				}
				walk(c.components);
				if (c.accessory) walk([c.accessory]);
			}
		};
		walk(body?.components);
	}

	/** Discord's limits on a modal (type 9 callback): title, custom_id, labels. */
	private checkModal(data: any) {
		const invalid = (why: string): never => {
			throw new DiscordError(400, 50035, "Invalid Form Body: " + why);
		};
		const over = (what: string, value: unknown, max: number) => {
			if (typeof value === "string" && value.length > max)
				invalid(`${what}: Must be ${max} or fewer in length.`);
		};
		over("modal title", data?.title, 45);
		over("modal custom_id", data?.custom_id, 100);
		const walk = (list: any[] | undefined) => {
			for (const c of list ?? []) {
				over("custom_id", c.custom_id, 100);
				over("label", c.label, 45);
				over("placeholder", c.placeholder, c.type === 4 ? 100 : 150);
				if (c.type === 4) over("value", c.value, 4000);
				walk(c.components);
				if (c.component) walk([c.component]);
			}
		};
		walk(data?.components);
	}

	/** Discord's limits on autocomplete choices (type 8 callback). */
	private checkChoices(data: any) {
		const choices: any[] = data?.choices ?? [];
		const invalid = (why: string): never => {
			throw new DiscordError(400, 50035, "Invalid Form Body: " + why);
		};
		if (choices.length > 25) invalid("choices: more than 25");
		for (const c of choices) {
			if (
				typeof c.name !== "string" ||
				c.name.length < 1 ||
				c.name.length > 100
			)
				invalid("choice name: Must be between 1 and 100 in length.");
			if (typeof c.value === "string" && c.value.length > 100)
				invalid("choice value: Must be 100 or fewer in length.");
		}
	}

	/** Edit a stored message (REST edit or interaction update) and send MESSAGE_UPDATE. */
	private applyEdit(msg: FakeMessage, body: any) {
		this.checkMessageBody(body, msg);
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
					? msg.attachments.filter((a: any) => keep.includes(a.id))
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
	private uploads(
		channelId: string,
		files: { filename: string; content: string }[],
	) {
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

	/** storeInteractionReplies: an interaction reply or followup becomes a message. */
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

	private storeReply(
		interactionId: string,
		data: any,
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
	private deleteStored(msg: FakeMessage) {
		msg.deleted = true;
		if (!this.ephemeralFor.has(msg.id))
			this.dispatchSoon("MESSAGE_DELETE", {
				id: msg.id,
				channel_id: msg.channel_id,
				guild_id: msg.guild_id,
			});
	}

	// helpers that throw Discord-shaped errors
	private channelOr404(id: string): FakeChannel {
		const c = this.channels.get(id);
		if (!c) throw new DiscordError(404, 10003, "Unknown Channel");
		return c;
	}
	private messageOr404(channelId: string, id: string): FakeMessage {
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
	private requirePerm(channel: FakeChannel, perm: bigint): void {
		if (!channel.guild_id) return; // DM
		const guild = this.guilds.get(channel.guild_id)!;
		const perms = guild.permissionsFor(this.botUser.id, channel);
		if (!(perms & P.ViewChannel))
			throw new DiscordError(403, 50001, "Missing Access");
		if ((perms & perm) !== perm)
			throw new DiscordError(403, 50013, "Missing Permissions");
	}

	private installRoutes(): void {
		this.route("GET", "/gateway/bot", () => ({
			status: 200,
			body: {
				url: this.baseUrl.replace("http", "ws") + "/gateway",
				shards: this.recommendedShards,
				session_start_limit: {
					total: 1000,
					remaining: 1000,
					reset_after: 0,
					max_concurrency: 1,
				},
			},
		}));
		this.route("GET", "/users/@me", () => ({
			status: 200,
			body: this.botUser,
		}));

		// application commands (global). Stored so a second boot sees them.
		const commands = this.registeredCommands;
		this.route("GET", "/applications/:app/commands", () => ({
			status: 200,
			body: [...commands.values()],
		}));
		this.route("POST", "/applications/:app/commands", ({ body }) => {
			const existing = [...commands.values()].find(
				(c) => c.name === body.name,
			);
			const cmd = {
				...body,
				id: existing?.id ?? snowflake(),
				application_id: this.applicationId,
				version: snowflake(),
			};
			commands.set(cmd.id, cmd);
			return { status: existing ? 200 : 201, body: cmd };
		});
		this.route(
			"DELETE",
			"/applications/:app/commands/:id",
			({ params }) => {
				commands.delete(params.id);
				return { status: 204 };
			},
		);

		// messages
		this.route(
			"POST",
			"/channels/:channel_id/messages",
			({ params, body }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(channel, P.ViewChannel | P.SendMessages);
				this.checkMessageBody(body);
				const attachments = this.uploads(
					channel.id,
					body?._files ?? [],
				);
				const msg = this.createMessage(
					channel,
					this.botUser,
					body?.content ?? "",
					{
						embeds: body?.embeds ?? [],
						components: body?.components ?? [],
						attachments,
						// the flags a message is created with that it keeps (IS_COMPONENTS_V2,
						// SUPPRESS_NOTIFICATIONS, SUPPRESS_EMBEDS)
						flags:
							(body?.flags ?? 0) &
							((1 << 15) | (1 << 12) | (1 << 2)),
						...(body?.poll ? { poll: body.poll } : {}),
						// a reply: Discord's type 19 (REPLY), with the reference
						...(body?.message_reference
							? {
									type: 19,
									message_reference: {
										message_id:
											body.message_reference.message_id,
										channel_id: channel.id,
										...(channel.guild_id
											? { guild_id: channel.guild_id }
											: {}),
									},
								}
							: {}),
					},
				);
				if (body?.allowed_mentions)
					this.allowedMentions.set(msg.id, body.allowed_mentions);
				const api = this.messageToApi(msg);
				// Discord echoes the bot's own messages back over the gateway.
				this.dispatchSoon("MESSAGE_CREATE", {
					...api,
					channel_type: channel.type,
				});
				return { status: 200, body: api };
			},
		);
		this.route(
			"GET",
			"/channels/:channel_id/messages/:message_id",
			({ params }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(channel, P.ViewChannel | P.ReadMessageHistory);
				return {
					status: 200,
					body: this.messageToApi(
						this.messageOr404(channel.id, params.message_id),
						false,
					),
				};
			},
		);
		this.route(
			"PATCH",
			"/channels/:channel_id/messages/:message_id",
			({ params, body }) => {
				const channel = this.channelOr404(params.channel_id);
				const msg = this.messageOr404(channel.id, params.message_id);
				if (msg.author.id !== this.botUser.id)
					throw new DiscordError(
						403,
						50005,
						"Cannot edit a message authored by another user",
					);
				return { status: 200, body: this.applyEdit(msg, body ?? {}) };
			},
		);
		this.route(
			"DELETE",
			"/channels/:channel_id/messages/:message_id",
			({ params }) => {
				const channel = this.channelOr404(params.channel_id);
				const msg = this.messageOr404(channel.id, params.message_id);
				if (msg.author.id !== this.botUser.id)
					this.requirePerm(channel, P.ManageMessages);
				msg.deleted = true;
				this.dispatchSoon("MESSAGE_DELETE", {
					id: msg.id,
					channel_id: channel.id,
					guild_id: channel.guild_id,
				});
				return { status: 204 };
			},
		);
		this.route(
			"POST",
			"/channels/:channel_id/messages/:message_id/crosspost",
			({ params }) => {
				const channel = this.channelOr404(params.channel_id);
				const msg = this.messageOr404(channel.id, params.message_id);
				if (channel.type !== 5)
					throw new DiscordError(
						400,
						50024,
						"Cannot execute action on this channel type",
					);
				if (msg.flags & 1)
					throw new DiscordError(
						400,
						40033,
						"This message has already been crossposted.",
					);
				msg.flags |= 1;
				return { status: 200, body: this.messageToApi(msg) };
			},
		);
		this.route(
			"PUT",
			"/channels/:channel_id/messages/:message_id/reactions/:emoji/@me",
			({ params }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(
					channel,
					P.ViewChannel | P.ReadMessageHistory | P.AddReactions,
				);
				const msg = this.messageOr404(channel.id, params.message_id);
				let r = msg.reactions.find((x) => x.emoji === params.emoji);
				if (!r)
					msg.reactions.push(
						(r = { emoji: params.emoji, user_ids: [] }),
					);
				if (!r.user_ids.includes(this.botUser.id))
					r.user_ids.push(this.botUser.id);
				return { status: 204 };
			},
		);
		this.route("POST", "/channels/:channel_id/typing", ({ params }) => {
			this.channelOr404(params.channel_id);
			return { status: 204 };
		});

		this.route(
			"DELETE",
			"/channels/:channel_id/messages/:message_id/reactions/:emoji/@me",
			({ params }) => {
				const channel = this.channelOr404(params.channel_id);
				const msg = this.messageOr404(channel.id, params.message_id);
				const r = msg.reactions.find((x) => x.emoji === params.emoji);
				if (r)
					r.user_ids = r.user_ids.filter(
						(u) => u !== this.botUser.id,
					);
				return { status: 204 };
			},
		);
		// remove every reaction with this emoji
		this.route(
			"DELETE",
			"/channels/:channel_id/messages/:message_id/reactions/:emoji",
			({ params }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(channel, P.ManageMessages);
				const msg = this.messageOr404(channel.id, params.message_id);
				msg.reactions = msg.reactions.filter(
					(x) => x.emoji !== params.emoji,
				);
				return { status: 204 };
			},
		);
		this.route(
			"DELETE",
			"/channels/:channel_id/messages/:message_id/reactions/:emoji/:user_id",
			({ params }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(channel, P.ManageMessages);
				const msg = this.messageOr404(channel.id, params.message_id);
				const r = msg.reactions.find((x) => x.emoji === params.emoji);
				if (r)
					r.user_ids = r.user_ids.filter((u) => u !== params.user_id);
				return { status: 204 };
			},
		);
		this.route(
			"GET",
			"/channels/:channel_id/messages",
			({ params, query }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(channel, P.ViewChannel | P.ReadMessageHistory);
				let list = [...this.messages.values()]
					.filter(
						(m) =>
							m.channel_id === channel.id &&
							!m.deleted &&
							!this.ephemeralFor.has(m.id),
					)
					.sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1)); // newest first
				const { before, after } = query;
				if (before)
					list = list.filter((m) => BigInt(m.id) < BigInt(before));
				if (after)
					list = list.filter((m) => BigInt(m.id) > BigInt(after));
				const limit = Math.min(Number(query.limit ?? 50), 100);
				return {
					status: 200,
					body: list
						.slice(0, limit)
						.map((m) => this.messageToApi(m, false)),
				};
			},
		);
		this.route(
			"POST",
			"/channels/:channel_id/messages/bulk-delete",
			({ params, body }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(channel, P.ManageMessages);
				const ids: string[] = body?.messages ?? [];
				if (ids.length < 2 || ids.length > 100)
					throw new DiscordError(
						400,
						50016,
						"You must provide between 2 and 100 messages",
					);
				for (const id of ids) {
					const m = this.messages.get(id);
					if (m && m.channel_id === channel.id) m.deleted = true;
				}
				this.dispatchSoon("MESSAGE_DELETE_BULK", {
					ids,
					channel_id: channel.id,
					guild_id: channel.guild_id,
				});
				return { status: 204 };
			},
		);
		this.route("GET", "/channels/:channel_id/pins", ({ params }) => {
			const channel = this.channelOr404(params.channel_id);
			const pins = [...this.messages.values()].filter(
				(m) => m.channel_id === channel.id && m.pinned && !m.deleted,
			);
			return {
				status: 200,
				body: pins.map((m) => this.messageToApi(m, false)),
			};
		});
		this.route(
			"PUT",
			"/channels/:channel_id/pins/:message_id",
			({ params }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(channel, P.ManageMessages);
				const msg = this.messageOr404(channel.id, params.message_id);
				msg.pinned = true;
				return { status: 204 };
			},
		);
		this.route(
			"DELETE",
			"/channels/:channel_id/pins/:message_id",
			({ params }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(channel, P.ManageMessages);
				const msg = this.messageOr404(channel.id, params.message_id);
				msg.pinned = false;
				return { status: 204 };
			},
		);

		// channels
		this.route("GET", "/channels/:channel_id", ({ params }) => {
			const channel = this.channelOr404(params.channel_id);
			return { status: 200, body: channelToApi(channel) };
		});
		this.route("PATCH", "/channels/:channel_id", ({ params, body }) => {
			const channel = this.channelOr404(params.channel_id);
			this.requirePerm(channel, P.ManageChannels);
			if (body.name !== undefined) channel.name = body.name;
			if (body.rate_limit_per_user !== undefined)
				(channel as any).rate_limit_per_user = body.rate_limit_per_user;
			if (body.topic !== undefined) (channel as any).topic = body.topic;
			if (body.parent_id !== undefined)
				(channel as any).parent_id = body.parent_id;
			if (body.permission_overwrites !== undefined) {
				channel.permission_overwrites = body.permission_overwrites.map(
					(o: any) => ({
						id: o.id,
						type: Number(o.type) as 0 | 1,
						allow: BigInt(o.allow ?? 0),
						deny: BigInt(o.deny ?? 0),
					}),
				);
			}
			const api = {
				...channelToApi(channel),
				...pickChannelExtras(channel),
			};
			this.dispatchSoon("CHANNEL_UPDATE", api);
			return { status: 200, body: api };
		});
		this.route("DELETE", "/channels/:channel_id", ({ params }) => {
			const channel = this.channelOr404(params.channel_id);
			this.requirePerm(channel, P.ManageChannels);
			this.channels.delete(channel.id);
			const guild = this.guilds.get(channel.guild_id);
			if (guild)
				guild.channels.splice(guild.channels.indexOf(channel), 1);
			const api = channelToApi(channel);
			this.dispatchSoon("CHANNEL_DELETE", api);
			return { status: 200, body: api };
		});
		this.route(
			"PUT",
			"/channels/:channel_id/permissions/:overwrite_id",
			({ params, body }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(channel, P.ManageRoles);
				channel.permission_overwrites =
					channel.permission_overwrites.filter(
						(o) => o.id !== params.overwrite_id,
					);
				channel.permission_overwrites.push({
					id: params.overwrite_id,
					type: Number(body.type) as 0 | 1,
					allow: BigInt(body.allow ?? 0),
					deny: BigInt(body.deny ?? 0),
				});
				this.dispatchSoon("CHANNEL_UPDATE", channelToApi(channel));
				return { status: 204 };
			},
		);
		this.route(
			"DELETE",
			"/channels/:channel_id/permissions/:overwrite_id",
			({ params }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(channel, P.ManageRoles);
				channel.permission_overwrites =
					channel.permission_overwrites.filter(
						(o) => o.id !== params.overwrite_id,
					);
				this.dispatchSoon("CHANNEL_UPDATE", channelToApi(channel));
				return { status: 204 };
			},
		);
		this.route("POST", "/guilds/:guild_id/channels", ({ params, body }) => {
			const guild = this.guildOr404(params.guild_id);
			const botPerms = guild.permissionsFor(this.botUser.id);
			if (!(botPerms & P.ManageChannels))
				throw new DiscordError(403, 50013, "Missing Permissions");
			// like Discord: overwrites may only allow or deny what the bot itself has
			if (!(botPerms & P.Administrator))
				for (const o of body.permission_overwrites ?? [])
					if (
						(BigInt(o.allow ?? 0) | BigInt(o.deny ?? 0)) &
						~botPerms
					)
						throw new DiscordError(
							403,
							50013,
							"Missing Permissions",
						);
			if (
				body.parent_id &&
				guild.channels.filter(
					(c) => (c as any).parent_id === body.parent_id,
				).length >= 50
			)
				throw new DiscordError(400, 50035, "Invalid Form Body");
			const channel = guild.addChannel(body.name, {
				type: body.type ?? 0,
				overwrites: (body.permission_overwrites ?? []).map(
					(o: any) => ({
						id: o.id,
						type: Number(o.type) as 0 | 1,
						allow: BigInt(o.allow ?? 0),
						deny: BigInt(o.deny ?? 0),
					}),
				),
				parent_id: body.parent_id ?? undefined,
				topic: body.topic ?? undefined,
			});
			return {
				status: 201,
				body: {
					...channelToApi(channel),
					...pickChannelExtras(channel),
				},
			};
		});

		// DMs
		this.route("POST", "/users/@me/channels", ({ body }) => {
			const user = [...this.guilds.values()]
				.map((g) => g.members.get(body.recipient_id)?.user)
				.find(Boolean);
			if (!user) throw new DiscordError(404, 10013, "Unknown User");
			const ch = this.dmChannelFor(user);
			return {
				status: 200,
				body: {
					id: ch.id,
					type: 1,
					last_message_id: ch.last_message_id,
					recipients: [user],
				},
			};
		});

		// a guild the bot isn't in: 403 Missing Access (10004 Unknown Guild once it's deleted)
		this.route("GET", "/guilds/:guild_id", ({ params }) => {
			const guild = this.guildOr404(params.guild_id);
			if (!guild.members.has(this.botUser.id))
				throw new DiscordError(403, 50001, "Missing Access");
			const {
				members: _m,
				channels: _c,
				threads: _t,
				presences: _p,
				voice_states: _v,
				joined_at: _j,
				large: _l,
				member_count: _n,
				unavailable: _u,
				stage_instances: _s,
				guild_scheduled_events: _e,
				...api
			} = guild.toGatewayPayload() as Record<string, unknown>;
			return { status: 200, body: api };
		});

		// members & roles
		this.route(
			"GET",
			"/guilds/:guild_id/roles/member-counts",
			({ params }) => {
				const guild = this.guildOr404(params.guild_id);
				const counts: Record<string, number> = {};
				for (const r of guild.roles)
					if (r.id !== guild.id)
						counts[r.id] = [...guild.members.values()].filter((m) =>
							m.roles.includes(r.id),
						).length;
				return { status: 200, body: counts };
			},
		);
		this.route(
			"GET",
			"/guilds/:guild_id/members/:user_id",
			({ params }) => {
				const guild = this.guildOr404(params.guild_id);
				const m = guild.members.get(params.user_id);
				if (!m) throw new DiscordError(404, 10007, "Unknown Member");
				return { status: 200, body: memberToApi(m) };
			},
		);
		const roleChange =
			(add: boolean) =>
			({
				params,
			}: {
				params: RouteParams<"/guilds/:guild_id/members/:user_id/roles/:role_id">;
			}) => {
				const guild = this.guildOr404(params.guild_id);
				const m = guild.members.get(params.user_id);
				if (!m) throw new DiscordError(404, 10007, "Unknown Member");
				const role = guild.roles.find((r) => r.id === params.role_id);
				if (!role) throw new DiscordError(404, 10011, "Unknown Role");
				if (!(guild.permissionsFor(this.botUser.id) & P.ManageRoles))
					throw new DiscordError(403, 50013, "Missing Permissions");
				if (role.position >= guild.highestRolePosition(this.botUser.id))
					throw new DiscordError(403, 50013, "Missing Permissions");
				m.roles = m.roles.filter((r) => r !== role.id);
				if (add) m.roles.push(role.id);
				this.dispatchSoon("GUILD_MEMBER_UPDATE", {
					guild_id: guild.id,
					...memberToApi(m),
				});
				return { status: 204 };
			};
		this.route(
			"PUT",
			"/guilds/:guild_id/members/:user_id/roles/:role_id",
			roleChange(true),
		);
		this.route(
			"DELETE",
			"/guilds/:guild_id/members/:user_id/roles/:role_id",
			roleChange(false),
		);
		this.route("PUT", "/guilds/:guild_id/bans/:user_id", ({ params }) => {
			const guild = this.guildOr404(params.guild_id);
			if (!(guild.permissionsFor(this.botUser.id) & P.BanMembers))
				throw new DiscordError(403, 50013, "Missing Permissions");
			const m = guild.members.get(params.user_id);
			if (m) {
				guild.members.delete(params.user_id);
				this.dispatchSoon("GUILD_MEMBER_REMOVE", {
					guild_id: guild.id,
					user: m.user,
				});
			}
			return { status: 204 };
		});

		// interactions (no bot token on these routes)
		const recordResponse = (id: string, r: unknown) => {
			const list = this.interactionResponses.get(id);
			if (!list)
				throw new DiscordError(404, 10062, "Unknown interaction");
			list.push(r);
		};
		const tokenToId = (token: string) => token.replace(/^itoken-/, "");
		/** Record a response real Discord would reject, then reject it the same way. */
		const reject = (
			route: string,
			id: string,
			status: number,
			code: number,
			message: string,
		): never => {
			this.interactionErrors.push({
				route,
				interaction: id,
				code,
				message,
			});
			throw new DiscordError(status, code, message);
		};
		/** Followups and @original need the initial response first (Discord: 10015 Unknown Webhook). */
		const requireAcked = (route: string, id: string) => {
			const list = this.interactionResponses.get(id);
			if (!list) reject(route, id, 404, 10062, "Unknown interaction");
			if (!list!.some((r) => r.kind === "callback"))
				reject(route, id, 404, 10015, "Unknown Webhook");
		};
		this.route(
			"POST",
			"/interactions/:interaction_id/:token/callback",
			({ params, body }) => {
				const route =
					"POST /interactions/:interaction_id/:token/callback";
				const list = this.interactionResponses.get(
					params.interaction_id,
				);
				if (!list)
					throw new DiscordError(404, 10062, "Unknown interaction");
				if (list.some((r) => r.kind === "callback"))
					reject(
						route,
						params.interaction_id,
						400,
						40060,
						"Interaction has already been acknowledged.",
					);
				const created =
					this.interactionCreatedAt.get(params.interaction_id) ??
					Date.now();
				if (Date.now() - created > this.interactionDeadlineMs)
					reject(
						route,
						params.interaction_id,
						404,
						10062,
						"Unknown interaction",
					);
				// type 7 (UPDATE_MESSAGE) edits the message the component is on
				const source = this.interactionMessages.get(
					params.interaction_id,
				);
				if (body?.type === 4) this.checkMessageBody(body.data);
				if (body?.type === 8) this.checkChoices(body.data);
				if (body?.type === 9) this.checkModal(body.data);
				if (body?.type === 7 && source)
					this.checkMessageBody(body.data ?? {}, source);
				recordResponse(params.interaction_id, {
					kind: "callback",
					...body,
				});
				if (body?.type === 7 && source)
					this.applyEdit(source, body.data ?? {});
				if (
					this.storeInteractionReplies &&
					(body?.type === 4 || body?.type === 5)
				) {
					const reply = this.storeReply(
						params.interaction_id,
						body.data,
						body.type === 5,
					);
					if (reply)
						this.replyMessages.set(params.interaction_id, reply);
				}
				return { status: 204 };
			},
		);
		this.route(
			"PATCH",
			"/webhooks/:app/:token/messages/@original",
			({ params, body }) => {
				const id = tokenToId(params.token);
				requireAcked(
					"PATCH /webhooks/:app/:token/messages/@original",
					id,
				);
				// after a type 6/7 callback, "@original" is the message the component is on
				const source = this.interactionMessages.get(id);
				const cb = this.interactionResponses
					.get(id)
					?.find((r) => r.kind === "callback");
				const onSource = source && (cb?.type === 6 || cb?.type === 7);
				// otherwise it's the deferred reply ("thinking…"), a message without content
				this.checkMessageBody(
					body ?? {},
					onSource ? source : undefined,
				);
				recordResponse(id, { kind: "edit_original", data: body });
				if (source && (cb?.type === 6 || cb?.type === 7)) {
					return {
						status: 200,
						body: this.applyEdit(source, body ?? {}),
					};
				}
				const reply = this.replyMessages.get(id);
				if (reply)
					return {
						status: 200,
						body: this.applyEdit(reply, body ?? {}),
					};
				return { status: 200, body: { id: snowflake(), ...body } };
			},
		);
		this.route(
			"DELETE",
			"/webhooks/:app/:token/messages/@original",
			({ params }) => {
				requireAcked(
					"DELETE /webhooks/:app/:token/messages/@original",
					tokenToId(params.token),
				);
				recordResponse(tokenToId(params.token), {
					kind: "delete_original",
				});
				const reply = this.replyMessages.get(tokenToId(params.token));
				if (reply) this.deleteStored(reply);
				return { status: 204 };
			},
		);
		this.route("POST", "/webhooks/:app/:token", ({ params, body }) => {
			requireAcked("POST /webhooks/:app/:token", tokenToId(params.token));
			this.checkMessageBody(body);
			const id = tokenToId(params.token);
			recordResponse(id, {
				kind: "followup",
				data: body,
			});
			if (this.storeInteractionReplies) {
				// the first followup after a defer fills in the "thinking…" message
				const reply = this.replyMessages.get(id);
				if (reply && reply.flags & LOADING && !reply.deleted)
					return {
						status: 200,
						body: this.applyEdit(reply, body ?? {}),
					};
				const msg = this.storeReply(id, body);
				if (msg) return { status: 200, body: this.messageToApi(msg) };
			}
			return { status: 200, body: { id: snowflake(), ...body } };
		});
		// demo: a followup (storeInteractionReplies) edited or deleted
		const followupOr404 = (token: string, messageId: string) => {
			const m = this.messages.get(messageId);
			const meta = m?.interaction_metadata as { id?: string } | undefined;
			if (!m || m.deleted || meta?.id !== tokenToId(token))
				throw new DiscordError(404, 10008, "Unknown Message");
			return m;
		};
		this.route(
			"PATCH",
			"/webhooks/:app/:token/messages/:message_id",
			({ params, body }) => {
				const m = followupOr404(params.token, params.message_id);
				return { status: 200, body: this.applyEdit(m, body ?? {}) };
			},
		);
		this.route(
			"DELETE",
			"/webhooks/:app/:token/messages/:message_id",
			({ params }) => {
				this.deleteStored(
					followupOr404(params.token, params.message_id),
				);
				return { status: 204 };
			},
		);

		// feature routes

		// test commands: start a thread without a message (public thread, type 11)
		this.route(
			"POST",
			"/channels/:channel_id/threads",
			({ params, body }) => {
				const parent = this.channelOr404(params.channel_id);
				this.requirePerm(parent, P.CreatePublicThreads);
				const guild = this.guildOr404(parent.guild_id);
				const thread: FakeChannel = {
					id: snowflake(),
					guild_id: guild.id,
					name: body.name,
					type: body.type ?? 11,
					position: 0,
					permission_overwrites: [],
					last_message_id: null,
				};
				(thread as any).parent_id = parent.id;
				this.channels.set(thread.id, thread);
				this.names.set(thread.id, `thread:${body.name}`);
				const api = {
					...channelToApi(thread),
					parent_id: parent.id,
					owner_id: this.botUser.id,
					thread_metadata: {
						archived: false,
						auto_archive_duration:
							body.auto_archive_duration ?? 1440,
						locked: false,
						archive_timestamp: new Date().toISOString(),
					},
					member_count: 1,
					message_count: 0,
				};
				this.dispatchSoon("THREAD_CREATE", {
					...api,
					newly_created: true,
				});
				return { status: 201, body: api };
			},
		);

		// emoji commands: one custom emoji of a guild
		this.route(
			"GET",
			"/guilds/:guild_id/emojis/:emoji_id",
			({ params }) => {
				const guild = this.guildOr404(params.guild_id);
				const emoji = ((guild as any).emojis ?? []).find(
					(e: any) => e.id === params.emoji_id,
				);
				if (!emoji) throw new DiscordError(404, 10014, "Unknown Emoji");
				return { status: 200, body: emojiToApi(emoji) };
			},
		);

		// settings: emoji role restrictions (emoji restrict/unrestrict)
		this.route(
			"PATCH",
			"/guilds/:guild_id/emojis/:emoji_id",
			({ params, body }) => {
				const guild = this.guildOr404(params.guild_id);
				const emoji = ((guild as any).emojis ?? []).find(
					(e: any) => e.id === params.emoji_id,
				);
				if (!emoji) throw new DiscordError(404, 10014, "Unknown Emoji");
				if (
					!(
						guild.permissionsFor(this.botUser.id) &
						P.ManageGuildExpressions
					)
				)
					throw new DiscordError(403, 50013, "Missing Permissions");
				if (body.name !== undefined) emoji.name = body.name;
				if (body.roles !== undefined) emoji.roles = [...body.roles];
				setImmediate(() => this.sendEmojis(guild));
				return { status: 200, body: emojiToApi(emoji) };
			},
		);

		// tickets: users who reacted with an emoji (newest-first order not modelled)
		this.route(
			"GET",
			"/channels/:channel_id/messages/:message_id/reactions/:emoji",
			({ params, query }) => {
				const channel = this.channelOr404(params.channel_id);
				this.requirePerm(channel, P.ViewChannel | P.ReadMessageHistory);
				const msg = this.messageOr404(channel.id, params.message_id);
				const r = msg.reactions.find((x) => x.emoji === params.emoji);
				if (!r) throw new DiscordError(404, 10014, "Unknown Emoji");
				const limit = Math.min(Number(query.limit ?? 25), 100);
				const users = r.user_ids
					.map((id) =>
						id === this.botUser.id
							? this.botUser
							: [...this.guilds.values()]
									.map((g) => g.members.get(id)?.user)
									.find(Boolean),
					)
					.filter(Boolean);
				return { status: 200, body: users.slice(0, limit) };
			},
		);
		// a user by id
		this.route("GET", "/users/:user_id", ({ params }) => {
			if (params.user_id === this.botUser.id)
				return { status: 200, body: this.botUser };
			const user = [...this.guilds.values()]
				.map((g) => g.members.get(params.user_id)?.user)
				.find(Boolean);
			if (!user) throw new DiscordError(404, 10013, "Unknown User");
			return { status: 200, body: user };
		});
	}

	private guildOr404(id: string): FakeGuild {
		const g = this.guilds.get(id);
		if (!g) throw new DiscordError(404, 10004, "Unknown Guild");
		return g;
	}
}

/**
 * What a message body shows as text: its content, or for a components v2 message the text
 * of its text displays, one per line.
 */
export function messageText(body: {
	content?: string;
	components?: unknown[];
}): string {
	return body.content || textDisplays(body.components ?? []).join("\n");
}

/** The text of every text display in a components v2 message's components. */
function textDisplays(components: unknown[]): string[] {
	return components.flatMap((c) => {
		const comp = c as {
			type?: number;
			content?: string;
			components?: unknown[];
		};
		return [
			...(comp.type === 10 && typeof comp.content === "string"
				? [comp.content]
				: []),
			...textDisplays(comp.components ?? []),
		];
	});
}
