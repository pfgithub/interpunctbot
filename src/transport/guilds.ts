// Our own minimal guild state, from the gateway events through
// @discordjs/core (./core.ts); the bot's only cache of Discord's guilds:
//   - which guilds each shard has and whether they're available (READY / GUILD_CREATE /
//     GUILD_DELETE), and which events are joins and removals: src/lib/shard-guilds.ts;
//   - per guild: its name, the owner, the system channel, the member count (GUILD_CREATE's,
//     then counted on joins and leaves), the roles (name, permissions, position,
//     mentionable), the bot's own roles and its custom emojis (id, name, animated); per channel: its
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
import { ShardGuilds } from "../lib/shard-guilds";
import {
	comparePositions,
	highestFirst,
	type Positioned,
} from "../lib/role-order";
import {
	everyoneRole,
	type ChannelId,
	type GuildId,
	type RoleId,
	type UserId,
} from "../lib/snowflake";

export type GuildEvents = {
	/** The bot was added to a guild (a GUILD_CREATE for a guild its shard didn't have). */
	joined(guildId: GuildId, memberCount: number | undefined): void;
	/**
	 * The bot was removed from a guild: GUILD_DELETE without `unavailable`, or a guild its
	 * shard had that a fresh READY lacks.
	 */
	left(guildId: GuildId): void;
};

const ALL_PERMISSIONS = Object.values(PermissionFlagsBits).reduce(
	(a, b) => a | b,
	0n,
);

/** Threads have no overwrites of their own: their parent's apply. */
const THREAD_TYPES: ReadonlySet<ChannelType> = new Set([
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
	name?: string;
	ownerId?: UserId;
	systemChannelId?: ChannelId | null;
	memberCount?: number;
	roles: Map<RoleId, Role>;
	/** the bot's own roles (without @everyone) */
	botRoles: RoleId[];
	channels: Set<ChannelId>;
	/** custom emoji ids (only ids: commands fetch the rest when they need it) */
	/** custom emojis by id (commands fetch the rest, such as their roles, when they need it) */
	emojis: Map<string, Emoji>;
};
type ChannelInfo = {
	guildId: GuildId;
	type: ChannelType;
	name?: string;
	/** only stored when set */
	topic?: string;
};
type Channel =
	| (ChannelInfo & { overwrites: Overwrite[]; categoryId?: ChannelId })
	| (ChannelInfo & { parentId: ChannelId });

/**
 * What GuildState knows about a channel (or thread). The views and getters give ids of
 * their kind (src/lib/snowflake.ts): the gateway's ids enter the bot here.
 */
export type ChannelView = {
	id: ChannelId;
	guildId: GuildId;
	type: ChannelType;
	name: string | undefined;
	topic: string | undefined;
	/** a thread's parent channel */
	parentId: ChannelId | undefined;
	/** the category a channel (not a thread) is in */
	categoryId: ChannelId | undefined;
};
type Emoji = { name: string; animated: boolean };
/** What GuildState knows about a custom emoji. */
export type EmojiView = { id: string } & Emoji;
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
	type: ChannelType;
	name?: string | null;
	topic?: string | null;
	parent_id?: string | null;
	permission_overwrites?: APIOverwrite[];
};

function emptyGuild(): Guild {
	return {
		roles: new Map(),
		botRoles: [],
		channels: new Set(),
		emojis: new Map(),
	};
}
/** What GUILD_CREATE and GUILD_UPDATE both carry: the name, owner, system channel, roles. */
function setGuildFields(
	g: Guild,
	data: Pick<APIGuild, "name" | "owner_id" | "system_channel_id" | "roles">,
): void {
	g.name = data.name;
	g.ownerId = data.owner_id as UserId;
	g.systemChannelId = data.system_channel_id as ChannelId | null;
	g.roles = new Map(data.roles.map((r) => [r.id as RoleId, roleOf(r)]));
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
function emojisOf(
	list:
		| readonly {
				id: string | null;
				name: string | null;
				animated?: boolean;
		  }[]
		| undefined,
): Map<string, Emoji> {
	return new Map(
		(list ?? []).flatMap((e) =>
			e.id && e.name
				? [[e.id, { name: e.name, animated: !!e.animated }]]
				: [],
		),
	);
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
	// the gateway's ids enter the bot here: the handlers brand them (src/lib/snowflake.ts)
	/** which guilds each shard has, and whether each is available */
	private membership = new ShardGuilds<GuildId>();
	/** the details of the guilds `membership` has */
	private guilds = new Map<GuildId, Guild>();
	private channels = new Map<ChannelId, Channel>();
	private botId?: UserId;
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
			if (data.unavailable) return;
			this.guildCreated(shardId, data);
		});
		core.on(E.GuildUpdate, ({ data }) => {
			const g = this.guilds.get(data.id as GuildId);
			if (g) setGuildFields(g, data);
		});
		core.on(E.GuildEmojisUpdate, ({ data }) => {
			const g = this.guilds.get(data.guild_id as GuildId);
			if (g) g.emojis = emojisOf(data.emojis);
		});
		core.on(E.GuildDelete, ({ data }) => {
			const id = data.id as GuildId;
			if (this.membership.deleted(id, !!data.unavailable) !== "removed")
				return;
			this.forget(id);
			for (const l of this.listeners) l.left(id);
		});
	}

	/**
	 * A fresh session: this shard's guilds are exactly READY's (it lists unavailable ones
	 * too), each known again from its GUILD_CREATE. The ones it lacks are removals.
	 */
	private ready(shardId: number, data: GatewayReadyDispatchData): void {
		this.botId = data.user.id as UserId;
		this.appId = data.application.id;
		const listed = data.guilds.map((g) => g.id as GuildId);
		for (const [id, g] of this.membership.entries())
			if (g.shard === shardId) this.forget(id);
		const gone = this.membership.ready(shardId, listed);
		for (const id of listed) this.guilds.set(id, emptyGuild());
		for (const id of gone) for (const l of this.listeners) l.left(id);
	}

	/** A guild's full state; a join if its shard didn't have it. */
	private guildCreated(
		shardId: number,
		data: GatewayGuildCreateDispatchData,
	): void {
		const id = data.id as GuildId;
		const joined = this.membership.created(shardId, id);
		this.forget(id);
		const g = emptyGuild();
		setGuildFields(g, data);
		g.memberCount = data.member_count;
		g.emojis = emojisOf(data.emojis);
		const me = data.members?.find((m) => m.user?.id === this.botId);
		if (me) g.botRoles = me.roles as RoleId[];
		this.guilds.set(id, g);
		for (const c of data.channels ?? []) this.setChannel(id, c);
		for (const t of data.threads ?? []) this.setChannel(id, t);
		if (joined)
			for (const l of this.listeners) l.joined(id, data.member_count);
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
				.get(data.guild_id as GuildId)
				?.roles.set(data.role.id as RoleId, roleOf(data.role));
		core.on(E.GuildRoleCreate, setRole);
		core.on(E.GuildRoleUpdate, setRole);
		core.on(E.GuildRoleDelete, ({ data }) => {
			this.guilds
				.get(data.guild_id as GuildId)
				?.roles.delete(data.role_id as RoleId);
		});
		core.on(E.GuildMemberAdd, ({ data }) => {
			const g = this.guilds.get(data.guild_id as GuildId);
			if (g?.memberCount !== undefined) g.memberCount++;
		});
		core.on(E.GuildMemberRemove, ({ data }) => {
			const g = this.guilds.get(data.guild_id as GuildId);
			if (g?.memberCount !== undefined) g.memberCount--;
		});
		core.on(E.GuildMemberUpdate, ({ data }) => {
			if (data.user.id !== this.botId) return;
			const g = this.guilds.get(data.guild_id as GuildId);
			if (g) g.botRoles = data.roles as RoleId[];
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
			if (data.guild_id) this.setChannel(data.guild_id as GuildId, data);
		};
		core.on(E.ChannelCreate, setFromEvent);
		core.on(E.ChannelUpdate, setFromEvent);
		core.on(E.ThreadCreate, setFromEvent);
		core.on(E.ThreadUpdate, setFromEvent);
		core.on(E.ChannelDelete, ({ data }) =>
			this.deleteChannel(data.id as ChannelId),
		);
		core.on(E.ThreadDelete, ({ data }) =>
			this.deleteChannel(data.id as ChannelId),
		);
		core.on(E.ThreadListSync, ({ data }) => {
			for (const t of data.threads)
				this.setChannel(data.guild_id as GuildId, t);
		});
	}

	/** A guild's details, if it is available. */
	private availableGuild(guildId: GuildId): Guild | undefined {
		return this.membership.isAvailable(guildId)
			? this.guilds.get(guildId)
			: undefined;
	}

	/** Drops a guild's details and its channels. */
	private forget(guildId: GuildId): void {
		const g = this.guilds.get(guildId);
		if (!g) return;
		for (const c of g.channels) this.channels.delete(c);
		this.guilds.delete(guildId);
	}

	private setChannel(guildId: GuildId, c: ChannelPayload): void {
		const g = this.guilds.get(guildId);
		if (!g) return;
		const id = c.id as ChannelId;
		const parent = (c.parent_id ?? undefined) as ChannelId | undefined;
		const info: ChannelInfo = { guildId, type: c.type };
		if (c.name != null) info.name = c.name;
		if (c.topic) info.topic = c.topic;
		this.channels.set(
			id,
			THREAD_TYPES.has(c.type) && parent
				? { ...info, parentId: parent }
				: {
						...info,
						overwrites: overwritesOf(c.permission_overwrites),
						...(parent ? { categoryId: parent } : {}),
					},
		);
		g.channels.add(id);
	}

	private deleteChannel(id: ChannelId): void {
		const c = this.channels.get(id);
		if (!c) return;
		this.channels.delete(id);
		this.guilds.get(c.guildId)?.channels.delete(id);
	}

	get size(): number {
		return this.guilds.size;
	}

	has(guildId: GuildId): boolean {
		return this.guilds.has(guildId);
	}

	/** The bot's own user id, once a shard is ready. */
	get botUserId(): UserId | undefined {
		return this.botId;
	}

	/** The bot's application id (READY's), once a shard is ready. */
	get applicationId(): string | undefined {
		return this.appId;
	}

	/** The guild's name, if the guild is known. */
	guildName(guildId: GuildId): string | undefined {
		return this.guilds.get(guildId)?.name;
	}

	/** The server's owner; undefined if the guild isn't known or is unavailable. */
	ownerId(guildId: GuildId): UserId | undefined {
		return this.availableGuild(guildId)?.ownerId;
	}

	/** How many members the guild has, as the gateway counts them; undefined if not known. */
	memberCount(guildId: GuildId): number | undefined {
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
	role(guildId: GuildId, roleId: RoleId): RoleView | undefined {
		const r = this.guilds.get(guildId)?.roles.get(roleId);
		return r && { id: roleId, ...r };
	}

	/** The roles of a guild (@everyone included); empty if the guild isn't known. */
	roles(guildId: GuildId): RoleView[] {
		const g = this.guilds.get(guildId);
		return g ? [...g.roles].map(([id, r]) => ({ id, ...r })) : [];
	}

	/** The guild's custom emoji ids (none if the guild isn't known). */
	emojiIds(guildId: GuildId): string[] {
		return [...(this.guilds.get(guildId)?.emojis.keys() ?? [])];
	}

	/** The guild's custom emojis (none if the guild isn't known). */
	emojis(guildId: GuildId): EmojiView[] {
		return [...(this.guilds.get(guildId)?.emojis ?? [])].map(([id, e]) => ({
			id,
			...e,
		}));
	}

	/** One of the guild's custom emojis; undefined if it isn't the guild's (any more). */
	emoji(guildId: GuildId, emojiId: string): EmojiView | undefined {
		const e = this.guilds.get(guildId)?.emojis.get(emojiId);
		return e && { id: emojiId, ...e };
	}

	/** Whether the guild has this custom emoji (false if the guild isn't known). */
	hasEmoji(guildId: GuildId, emojiId: string): boolean {
		return this.guilds.get(guildId)?.emojis.has(emojiId) ?? false;
	}

	/** The gateway shard the guild is on. */
	shardOf(guildId: GuildId): number | undefined {
		return this.membership.shardOf(guildId);
	}

	/** A channel or thread of a guild the bot is in. */
	channel(channelId: ChannelId): ChannelView | undefined {
		const c = this.channels.get(channelId);
		if (!c) return undefined;
		return {
			id: channelId,
			guildId: c.guildId,
			type: c.type,
			name: c.name,
			topic: c.topic,
			parentId: "parentId" in c ? c.parentId : undefined,
			categoryId: "categoryId" in c ? c.categoryId : undefined,
		};
	}

	/** A guild's channels and threads; empty if the guild isn't known. */
	guildChannels(guildId: GuildId): ChannelView[] {
		const g = this.guilds.get(guildId);
		return g ? [...g.channels].flatMap((id) => this.channel(id) ?? []) : [];
	}

	/** A channel's permission overwrites in Discord's order; undefined for a thread or an unknown channel. */
	overwrites(channelId: ChannelId): readonly Overwrite[] | undefined {
		const c = this.channels.get(channelId);
		return c && "overwrites" in c ? c.overwrites : undefined;
	}

	/** The guild's system channel (welcome messages' {SystemMessagesChannel}), if any. */
	systemChannel(guildId: GuildId): ChannelId | null | undefined {
		return this.guilds.get(guildId)?.systemChannelId;
	}

	/** The channel's type, or undefined if it isn't a channel of a guild the bot is in. */
	channelType(channelId: ChannelId): ChannelType | undefined {
		return this.channels.get(channelId)?.type;
	}

	/** The guild a channel belongs to. */
	channelGuild(channelId: ChannelId): GuildId | undefined {
		return this.channels.get(channelId)?.guildId;
	}

	/** The bot's own roles in a guild, or undefined if it doesn't know them. */
	botRoles(guildId: GuildId): RoleId[] | undefined {
		return this.availableGuild(guildId)?.botRoles;
	}

	/** Guild-wide permissions (no channel overwrites). undefined: guild unknown. */
	guildPermissions(
		guildId: GuildId,
		userId: UserId,
		roles: readonly RoleId[],
	): bigint | undefined {
		const g = this.availableGuild(guildId);
		if (!g) return undefined;
		if (userId === g.ownerId) return ALL_PERMISSIONS;
		let perms = g.roles.get(everyoneRole(guildId))?.permissions ?? 0n;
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
		guildId: GuildId,
		channelId: ChannelId,
		userId: UserId,
		roles: readonly RoleId[],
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
				// a role overwrite's id is a role's
				roles.includes(o.id as RoleId)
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
	botGuildPermissions(guildId: GuildId): bigint | undefined {
		const roles = this.botRoles(guildId);
		if (!roles || !this.botId) return undefined;
		return this.guildPermissions(guildId, this.botId, roles);
	}

	/** The bot's own permissions in a channel. */
	botPermissionsFor(channelId: ChannelId): bigint | undefined {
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
		guildId: GuildId,
		userId: UserId,
		roles: readonly RoleId[],
	): boolean | undefined {
		const g = this.availableGuild(guildId);
		if (!g || !this.botId) return undefined;
		if (userId === g.ownerId || userId === this.botId) return false;
		if (this.botId === g.ownerId) return true;
		// @everyone is everyone's lowest role; roles the guild doesn't have don't count
		const everyone = {
			id: guildId,
			position: g.roles.get(everyoneRole(guildId))?.position ?? 0,
		};
		const highest = (ids: readonly RoleId[]): Positioned =>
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
