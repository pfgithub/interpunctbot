// Our own minimal guild state, from the gateway events through
// @discordjs/core (./core.ts); the bot's only cache of Discord's guilds:
//   - which guilds each shard has and whether they're available (READY / GUILD_CREATE /
//     GUILD_DELETE): a join is a GUILD_CREATE for a guild its shard didn't have, not the
//     GUILD_CREATEs after READY or a guild back from an outage; a removal is a GUILD_DELETE
//     without `unavailable`, or a guild the shard had that a fresh READY lacks;
//   - per guild: its name, the owner, the system channel, the member count (GUILD_CREATE's,
//     then counted on joins and leaves), the roles (name, permissions, position,
//     mentionable), the bot's own roles and the ids of its custom emojis; per channel: its
//     guild, type, name, topic, parent and permission overwrites (threads take their
//     parent's), so permissionsFor() can apply Discord's permission rules.
// No messages, no members except the bot's own roles.

import {
	ChannelType,
	GatewayDispatchEvents,
	OverwriteType,
	PermissionFlagsBits,
	type APIGuild,
	type APIOverwrite,
	type APIRole,
	type GatewayGuildCreateDispatchData,
	type GatewayReadyDispatchData,
} from "discord-api-types/v10";
import type { Core } from "./core";
import {
	comparePositions,
	highestFirst,
	type Positioned,
} from "../lib/role-order";
import type { ChannelId, GuildId, RoleId, UserId } from "../lib/snowflake";

export type GuildEvents = {
	/** The bot was added to a guild (a GUILD_CREATE for a guild its shard didn't have). */
	joined(guildId: string, memberCount: number | undefined): void;
	/**
	 * The bot was removed from a guild: GUILD_DELETE without `unavailable`, or a guild its
	 * shard had that a fresh READY lacks.
	 */
	left(guildId: string): void;
};

const ALL_PERMISSIONS = Object.values(PermissionFlagsBits).reduce(
	(a, b) => a | b,
	0n,
);

/** Threads have no overwrites of their own: their parent's apply. */
const THREAD_TYPES: ReadonlySet<number> = new Set([
	ChannelType.AnnouncementThread,
	ChannelType.PublicThread,
	ChannelType.PrivateThread,
]);

type Role = {
	name: string;
	permissions: bigint;
	position: number;
	mentionable: boolean;
	/** an integration's role (a bot's own, the booster role): nobody can give it */
	managed: boolean;
};
/** A permission overwrite. */
export type Overwrite = {
	id: string;
	type: OverwriteType;
	allow: bigint;
	deny: bigint;
};
type Guild = {
	shard: number;
	available: boolean;
	name?: string;
	ownerId?: string;
	systemChannelId?: string | null;
	memberCount?: number;
	roles: Map<string, Role>;
	/** the bot's own roles (without @everyone) */
	botRoles: string[];
	channels: Set<string>;
	/** custom emoji ids (only ids: commands fetch the rest when they need it) */
	emojis: Set<string>;
};
type ChannelInfo = {
	guildId: string;
	type: number;
	name?: string;
	/** only stored when set */
	topic?: string;
};
type Channel =
	| (ChannelInfo & { overwrites: Overwrite[]; categoryId?: string })
	| (ChannelInfo & { parentId: string });

/**
 * What GuildState knows about a channel (or thread). The views and getters give ids of
 * their kind (src/lib/snowflake.ts): the gateway's ids enter the bot here.
 */
export type ChannelView = {
	id: ChannelId;
	guildId: GuildId;
	type: number;
	name: string | undefined;
	topic: string | undefined;
	/** a thread's parent channel */
	parentId: ChannelId | undefined;
	/** the category a channel (not a thread) is in */
	categoryId: ChannelId | undefined;
};
/** What GuildState knows about a role. */
export type RoleView = {
	id: RoleId;
	name: string;
	position: number;
	permissions: bigint;
	mentionable: boolean;
	/** an integration's role (a bot's own, the booster role): nobody can give it */
	managed: boolean;
};

type ChannelPayload = {
	id: string;
	type: number;
	name?: string | null;
	topic?: string | null;
	parent_id?: string | null;
	permission_overwrites?: APIOverwrite[];
};

function emptyGuild(shard: number, available: boolean): Guild {
	return {
		shard,
		available,
		roles: new Map(),
		botRoles: [],
		channels: new Set(),
		emojis: new Set(),
	};
}
/** What GUILD_CREATE and GUILD_UPDATE both carry: the name, owner, system channel, roles. */
function setGuildFields(
	g: Guild,
	data: Pick<APIGuild, "name" | "owner_id" | "system_channel_id" | "roles">,
): void {
	g.name = data.name;
	g.ownerId = data.owner_id;
	g.systemChannelId = data.system_channel_id;
	g.roles = new Map(data.roles.map((r) => [r.id, roleOf(r)]));
}
function roleOf(r: APIRole): Role {
	return {
		name: r.name,
		permissions: BigInt(r.permissions),
		position: r.position,
		mentionable: r.mentionable,
		managed: !!r.managed,
	};
}
function emojiIds(list: readonly { id: string | null }[] | undefined) {
	return new Set((list ?? []).flatMap((e) => (e.id ? [e.id] : [])));
}
function overwritesOf(list: APIOverwrite[] | undefined): Overwrite[] {
	return (list ?? []).map((o) => ({
		id: o.id,
		type: o.type,
		allow: BigInt(o.allow),
		deny: BigInt(o.deny),
	}));
}

export class GuildState {
	private guilds = new Map<string, Guild>();
	private channels = new Map<string, Channel>();
	private botId?: string;
	private appId?: string;

	/** What joins and removals trigger (listen): src/bot/app.ts's, once the bot starts. */
	private readonly listeners: GuildEvents[] = [];

	/** Calls `events` on every join and removal from now on. */
	listen(events: GuildEvents): void {
		this.listeners.push(events);
	}

	constructor(core: Core) {
		this.listenToGuilds(core);
		this.listenToRolesAndMembers(core);
		this.listenToChannels(core);
	}

	/** READY, GUILD_CREATE/UPDATE/DELETE and emoji updates: which guilds there are. */
	private listenToGuilds(core: Core): void {
		const E = GatewayDispatchEvents;
		core.on(E.Ready, ({ data, shardId }) => this.ready(shardId, data));
		core.on(E.GuildCreate, ({ data, shardId }) => {
			if ((data as { unavailable?: boolean }).unavailable) return;
			this.guildCreated(shardId, data);
		});
		core.on(E.GuildUpdate, ({ data }) => {
			const g = this.guilds.get(data.id);
			if (g) setGuildFields(g, data);
		});
		core.on(E.GuildEmojisUpdate, ({ data }) => {
			const g = this.guilds.get(data.guild_id);
			if (g) g.emojis = emojiIds(data.emojis);
		});
		core.on(E.GuildDelete, ({ data }) => {
			if (data.unavailable) {
				const g = this.guilds.get(data.id);
				if (g) g.available = false;
				return;
			}
			if (!this.guilds.has(data.id)) return;
			this.forget(data.id);
			for (const l of this.listeners) l.left(data.id);
		});
	}

	/**
	 * A fresh session: this shard's guilds are exactly READY's. One the shard had that
	 * READY lacks removed the bot while the old session couldn't see it (Discord sends no
	 * GUILD_DELETE for that): a removal. READY lists unavailable guilds too.
	 */
	private ready(shardId: number, data: GatewayReadyDispatchData): void {
		this.botId = data.user.id;
		this.appId = data.application.id;
		const listed = new Set(data.guilds.map((g) => g.id));
		const gone: string[] = [];
		for (const [id, g] of this.guilds)
			if (g.shard === shardId) {
				this.forget(id);
				if (!listed.has(id)) gone.push(id);
			}
		for (const g of data.guilds)
			this.guilds.set(g.id, emptyGuild(shardId, false));
		for (const id of gone) for (const l of this.listeners) l.left(id);
	}

	/** A guild's full state; a join if its shard didn't have it. */
	private guildCreated(
		shardId: number,
		data: GatewayGuildCreateDispatchData,
	): void {
		const known = this.guilds.has(data.id);
		if (known) this.forget(data.id);
		const g = emptyGuild(shardId, true);
		setGuildFields(g, data);
		g.memberCount = data.member_count;
		g.emojis = emojiIds(data.emojis);
		const me = data.members?.find((m) => m.user?.id === this.botId);
		if (me) g.botRoles = me.roles;
		this.guilds.set(data.id, g);
		for (const c of data.channels ?? []) this.setChannel(data.id, c);
		for (const t of data.threads ?? []) this.setChannel(data.id, t);
		if (!known)
			for (const l of this.listeners)
				l.joined(data.id, data.member_count);
	}

	/** Roles, the member count, and the bot's own roles. */
	private listenToRolesAndMembers(core: Core): void {
		const E = GatewayDispatchEvents;
		const setRole = ({
			data,
		}: {
			data: { guild_id: string; role: APIRole };
		}) =>
			this.guilds
				.get(data.guild_id)
				?.roles.set(data.role.id, roleOf(data.role));
		core.on(E.GuildRoleCreate, setRole);
		core.on(E.GuildRoleUpdate, setRole);
		core.on(E.GuildRoleDelete, ({ data }) => {
			this.guilds.get(data.guild_id)?.roles.delete(data.role_id);
		});
		core.on(E.GuildMemberAdd, ({ data }) => {
			const g = this.guilds.get(data.guild_id);
			if (g?.memberCount !== undefined) g.memberCount++;
		});
		core.on(E.GuildMemberRemove, ({ data }) => {
			const g = this.guilds.get(data.guild_id);
			if (g?.memberCount !== undefined) g.memberCount--;
		});
		core.on(E.GuildMemberUpdate, ({ data }) => {
			if (data.user.id !== this.botId) return;
			const g = this.guilds.get(data.guild_id);
			if (g) g.botRoles = data.roles;
		});
	}

	/** Channels and threads. */
	private listenToChannels(core: Core): void {
		const E = GatewayDispatchEvents;
		const setFromEvent = ({
			data,
		}: {
			data: ChannelPayload & { guild_id?: string };
		}) => {
			if (data.guild_id) this.setChannel(data.guild_id, data);
		};
		core.on(E.ChannelCreate, setFromEvent);
		core.on(E.ChannelUpdate, setFromEvent);
		core.on(E.ThreadCreate, setFromEvent);
		core.on(E.ThreadUpdate, setFromEvent);
		core.on(E.ChannelDelete, ({ data }) => this.deleteChannel(data.id));
		core.on(E.ThreadDelete, ({ data }) => this.deleteChannel(data.id));
		core.on(E.ThreadListSync, ({ data }) => {
			for (const t of data.threads) this.setChannel(data.guild_id, t);
		});
	}

	private forget(guildId: string): void {
		const g = this.guilds.get(guildId);
		if (!g) return;
		for (const c of g.channels) this.channels.delete(c);
		this.guilds.delete(guildId);
	}

	private setChannel(guildId: string, c: ChannelPayload): void {
		const g = this.guilds.get(guildId);
		if (!g) return;
		const info: ChannelInfo = { guildId, type: c.type };
		if (c.name != null) info.name = c.name;
		if (c.topic) info.topic = c.topic;
		this.channels.set(
			c.id,
			THREAD_TYPES.has(c.type) && c.parent_id
				? { ...info, parentId: c.parent_id }
				: {
						...info,
						overwrites: overwritesOf(c.permission_overwrites),
						...(c.parent_id ? { categoryId: c.parent_id } : {}),
					},
		);
		g.channels.add(c.id);
	}

	private deleteChannel(id: string): void {
		const c = this.channels.get(id);
		if (!c) return;
		this.channels.delete(id);
		this.guilds.get(c.guildId)?.channels.delete(id);
	}

	get size(): number {
		return this.guilds.size;
	}

	has(guildId: string): boolean {
		return this.guilds.has(guildId);
	}

	/** The bot's own user id, once a shard is ready. */
	get botUserId(): UserId | undefined {
		return this.botId as UserId | undefined;
	}

	/** The bot's application id (READY's), once a shard is ready. */
	get applicationId(): string | undefined {
		return this.appId;
	}

	/** The guild's name, if the guild is known. */
	guildName(guildId: string): string | undefined {
		return this.guilds.get(guildId)?.name;
	}

	/** The server's owner; undefined if the guild isn't known. */
	ownerId(guildId: string): UserId | undefined {
		const g = this.guilds.get(guildId);
		return g && g.available ? (g.ownerId as UserId | undefined) : undefined;
	}

	/** How many members the guild has, as the gateway counts them; undefined if not known. */
	memberCount(guildId: string): number | undefined {
		return this.guilds.get(guildId)?.memberCount;
	}

	/**
	 * Every guild's member count, summed: what ip!stats calls its users. An unavailable
	 * guild counts with its last known count; one never seen since READY has none.
	 */
	totalMemberCount(): number {
		let total = 0;
		for (const g of this.guilds.values())
			total += Math.max(0, g.memberCount ?? 0);
		return total;
	}

	/** A role of a guild, or undefined if either isn't known. */
	role(guildId: string, roleId: string): RoleView | undefined {
		const r = this.guilds.get(guildId)?.roles.get(roleId);
		return r && { id: roleId as RoleId, ...r };
	}

	/** The roles of a guild (@everyone included); empty if the guild isn't known. */
	roles(guildId: string): RoleView[] {
		const g = this.guilds.get(guildId);
		return g
			? [...g.roles].map(([id, r]) => ({ id: id as RoleId, ...r }))
			: [];
	}

	/** The guild's custom emoji ids (none if the guild isn't known). */
	emojiIds(guildId: string): string[] {
		return [...(this.guilds.get(guildId)?.emojis ?? [])];
	}

	/** Whether the guild has this custom emoji (false if the guild isn't known). */
	hasEmoji(guildId: string, emojiId: string): boolean {
		return this.guilds.get(guildId)?.emojis.has(emojiId) ?? false;
	}

	/** The gateway shard the guild is on. */
	shardOf(guildId: string): number | undefined {
		return this.guilds.get(guildId)?.shard;
	}

	/** A channel or thread of a guild the bot is in. */
	channel(channelId: string): ChannelView | undefined {
		const c = this.channels.get(channelId);
		if (!c) return undefined;
		return {
			id: channelId as ChannelId,
			guildId: c.guildId as GuildId,
			type: c.type,
			name: c.name,
			topic: c.topic,
			parentId: "parentId" in c ? (c.parentId as ChannelId) : undefined,
			categoryId:
				"categoryId" in c
					? (c.categoryId as ChannelId | undefined)
					: undefined,
		};
	}

	/** A guild's channels and threads; empty if the guild isn't known. */
	guildChannels(guildId: string): ChannelView[] {
		const g = this.guilds.get(guildId);
		return g ? [...g.channels].flatMap((id) => this.channel(id) ?? []) : [];
	}

	/** A channel's permission overwrites in Discord's order; undefined for a thread or an unknown channel. */
	overwrites(channelId: string): readonly Overwrite[] | undefined {
		const c = this.channels.get(channelId);
		return c && "overwrites" in c ? c.overwrites : undefined;
	}

	/** The guild's system channel (welcome messages' {SystemMessagesChannel}), if any. */
	systemChannel(guildId: string): ChannelId | null | undefined {
		return this.guilds.get(guildId)?.systemChannelId as
			ChannelId | null | undefined;
	}

	/** The channel's type, or undefined if it isn't a channel of a guild the bot is in. */
	channelType(channelId: string): number | undefined {
		return this.channels.get(channelId)?.type;
	}

	/** The guild a channel belongs to. */
	channelGuild(channelId: string): GuildId | undefined {
		return this.channels.get(channelId)?.guildId as GuildId | undefined;
	}

	/** The bot's own roles in a guild, or undefined if it doesn't know them. */
	botRoles(guildId: string): RoleId[] | undefined {
		const g = this.guilds.get(guildId);
		return g && g.available ? (g.botRoles as RoleId[]) : undefined;
	}

	/** Guild-wide permissions (no channel overwrites). undefined: guild unknown. */
	guildPermissions(
		guildId: string,
		userId: string,
		roles: readonly string[],
	): bigint | undefined {
		const g = this.guilds.get(guildId);
		if (!g || !g.available) return undefined;
		if (userId === g.ownerId) return ALL_PERMISSIONS;
		let perms = g.roles.get(guildId)?.permissions ?? 0n; // @everyone
		for (const r of roles) perms |= g.roles.get(r)?.permissions ?? 0n;
		if (perms & PermissionFlagsBits.Administrator) return ALL_PERMISSIONS;
		return perms;
	}

	/**
	 * A member's permissions in a channel, by Discord's rules (owner, Administrator, then the
	 * @everyone, role and member overwrites; a thread uses its parent's). `guildId` is the
	 * guild `roles` are from: a channel of another guild gives no permissions (a member of
	 * one server isn't one of another, whatever a custom_id names). undefined: the channel
	 * or guild isn't known.
	 */
	permissionsFor(
		guildId: string,
		channelId: string,
		userId: string,
		roles: readonly string[],
	): bigint | undefined {
		let c = this.channels.get(channelId);
		if (c && "parentId" in c) c = this.channels.get(c.parentId);
		if (!c || "parentId" in c) return undefined;
		if (c.guildId !== guildId) return 0n;
		let perms = this.guildPermissions(c.guildId, userId, roles);
		if (perms === undefined || perms === ALL_PERMISSIONS) return perms;
		const everyone = c.overwrites.find((o) => o.id === c.guildId);
		if (everyone) perms = (perms & ~everyone.deny) | everyone.allow;
		let allow = 0n,
			deny = 0n;
		for (const o of c.overwrites) {
			if (
				o.type === OverwriteType.Role &&
				o.id !== c.guildId &&
				roles.includes(o.id)
			) {
				allow |= o.allow;
				deny |= o.deny;
			}
		}
		perms = (perms & ~deny) | allow;
		const member = c.overwrites.find(
			(o) => o.type === OverwriteType.Member && o.id === userId,
		);
		if (member) perms = (perms & ~member.deny) | member.allow;
		return perms;
	}

	/** The bot's own guild-wide permissions (no channel overwrites); undefined: unknown. */
	botGuildPermissions(guildId: string): bigint | undefined {
		const roles = this.botRoles(guildId);
		if (!roles || !this.botId) return undefined;
		return this.guildPermissions(guildId, this.botId, roles);
	}

	/** The bot's own permissions in a channel. */
	botPermissionsFor(channelId: string): bigint | undefined {
		const guildId = this.channelGuild(channelId);
		if (!guildId || !this.botId) return undefined;
		const roles = this.botRoles(guildId);
		if (!roles) return undefined;
		return this.permissionsFor(guildId, channelId, this.botId, roles);
	}

	/**
	 * Whether the bot outranks a member with these roles (may kick, ban or rename them, given
	 * the permission): not the owner, not the bot, and the bot's highest role is above theirs
	 * (ties go to the lower id, as Discord sorts them).
	 */
	botOutranks(
		guildId: string,
		userId: string,
		roles: readonly string[],
	): boolean | undefined {
		const g = this.guilds.get(guildId);
		if (!g || !g.available || !this.botId) return undefined;
		if (userId === g.ownerId || userId === this.botId) return false;
		if (this.botId === g.ownerId) return true;
		// @everyone is everyone's lowest role; roles the guild doesn't have don't count
		const everyone = {
			id: guildId,
			position: g.roles.get(guildId)?.position ?? 0,
		};
		const highest = (ids: readonly string[]): Positioned =>
			// the list starts with @everyone
			highestFirst([
				everyone,
				...ids.flatMap((id) => {
					const r = g.roles.get(id);
					return r ? [{ id, position: r.position }] : [];
				}),
			])[0]!;
		return comparePositions(highest(g.botRoles), highest(roles)) > 0;
	}
}
