// Our own minimal guild state (Phase 6, stage 3), from the gateway events through the
// @discordjs/core adapter (./core.ts). Handlers that moved off discord.js read this, not
// discord.js's caches:
//   - which guilds each shard has and whether they're available (READY / GUILD_CREATE /
//     GUILD_DELETE): a join is a GUILD_CREATE for a guild its shard didn't have, not the
//     GUILD_CREATEs after READY or a guild back from an outage;
//   - per guild: the owner, the system channel, the roles' permissions and positions, and
//     the bot's own roles; per channel: its guild, type, parent and permission overwrites
//     (threads take their parent's), so permissionsFor() answers what discord.js's
//     channel.permissionsFor(member) did.
// No messages, no members except the bot's own roles.

import {
	GatewayDispatchEvents,
	PermissionFlagsBits,
	type APIOverwrite,
	type APIRole,
} from "discord-api-types/v10";
import type { Core } from "./core";

export type GuildEvents = {
	/** The bot was added to a guild (a GUILD_CREATE for a guild its shard didn't have). */
	joined(guildId: string, memberCount: number | undefined): void;
	/** The bot was removed from a guild (GUILD_DELETE without `unavailable`). */
	left(guildId: string): void;
};

const ALL = Object.values(PermissionFlagsBits).reduce((a, b) => a | b, 0n);

type Role = { permissions: bigint; position: number };
type Overwrite = { id: string; type: number; allow: bigint; deny: bigint };
type Guild = {
	shard: number;
	available: boolean;
	ownerId?: string;
	systemChannelId?: string | null;
	roles: Map<string, Role>;
	/** the bot's own roles (without @everyone) */
	myRoles: string[];
	channels: Set<string>;
};
type Channel =
	| { guildId: string; type: number; overwrites: Overwrite[] }
	| { guildId: string; type: number; parentId: string };

function roleOf(r: APIRole): Role {
	return { permissions: BigInt(r.permissions), position: r.position };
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

	/** What joins and removals trigger (set by index.ts; nothing until then). */
	events: GuildEvents = { joined: () => {}, left: () => {} };

	constructor(core: Core) {
		const E = GatewayDispatchEvents;
		core.on(E.Ready, ({ data, shardId }) => {
			this.botId = data.user.id;
			// a fresh session: this shard's guilds are exactly READY's
			for (const [id, g] of this.guilds)
				if (g.shard === shardId) this.forget(id);
			for (const g of data.guilds)
				this.guilds.set(g.id, this.emptyGuild(shardId, false));
		});
		core.on(E.GuildCreate, ({ data, shardId }) => {
			if ((data as { unavailable?: boolean }).unavailable) return;
			const known = this.guilds.has(data.id);
			if (known) this.forget(data.id);
			const g = this.emptyGuild(shardId, true);
			g.ownerId = data.owner_id;
			g.systemChannelId = data.system_channel_id;
			for (const r of data.roles) g.roles.set(r.id, roleOf(r));
			const me = data.members?.find((m) => m.user?.id === this.botId);
			if (me) g.myRoles = me.roles;
			this.guilds.set(data.id, g);
			for (const c of data.channels ?? []) this.setChannel(data.id, c);
			for (const t of data.threads ?? []) this.setChannel(data.id, t);
			if (!known) this.events.joined(data.id, data.member_count);
		});
		core.on(E.GuildUpdate, ({ data }) => {
			const g = this.guilds.get(data.id);
			if (!g) return;
			g.ownerId = data.owner_id;
			g.systemChannelId = data.system_channel_id;
			g.roles = new Map(data.roles.map((r) => [r.id, roleOf(r)]));
		});
		core.on(E.GuildDelete, ({ data }) => {
			if (data.unavailable) {
				const g = this.guilds.get(data.id);
				if (g) g.available = false;
				return;
			}
			if (!this.guilds.has(data.id)) return;
			this.forget(data.id);
			this.events.left(data.id);
		});
		core.on(E.GuildRoleCreate, ({ data }) =>
			this.guilds
				.get(data.guild_id)
				?.roles.set(data.role.id, roleOf(data.role)),
		);
		core.on(E.GuildRoleUpdate, ({ data }) =>
			this.guilds
				.get(data.guild_id)
				?.roles.set(data.role.id, roleOf(data.role)),
		);
		core.on(E.GuildRoleDelete, ({ data }) => {
			this.guilds.get(data.guild_id)?.roles.delete(data.role_id);
		});
		core.on(E.GuildMemberUpdate, ({ data }) => {
			if (data.user.id !== this.botId) return;
			const g = this.guilds.get(data.guild_id);
			if (g) g.myRoles = data.roles;
		});
		const setFromEvent = ({
			data,
		}: {
			data: {
				id: string;
				guild_id?: string;
				type: number;
				parent_id?: string | null;
				permission_overwrites?: APIOverwrite[];
			};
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

	private emptyGuild(shard: number, available: boolean): Guild {
		return {
			shard,
			available,
			roles: new Map(),
			myRoles: [],
			channels: new Set(),
		};
	}

	private forget(guildId: string): void {
		const g = this.guilds.get(guildId);
		if (!g) return;
		for (const c of g.channels) this.channels.delete(c);
		this.guilds.delete(guildId);
	}

	private setChannel(
		guildId: string,
		c: {
			id: string;
			type: number;
			parent_id?: string | null;
			permission_overwrites?: APIOverwrite[];
		},
	): void {
		const g = this.guilds.get(guildId);
		if (!g) return;
		// threads (10, 11, 12) have no overwrites of their own: their parent's apply
		const isThread = c.type === 10 || c.type === 11 || c.type === 12;
		this.channels.set(
			c.id,
			isThread && c.parent_id
				? { guildId, type: c.type, parentId: c.parent_id }
				: {
						guildId,
						type: c.type,
						overwrites: overwritesOf(c.permission_overwrites),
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

	/** The guild's system channel (welcome messages' {SystemMessagesChannel}), if any. */
	systemChannel(guildId: string): string | null | undefined {
		return this.guilds.get(guildId)?.systemChannelId;
	}

	/** The channel's type, or undefined if it isn't a channel of a guild the bot is in. */
	channelType(channelId: string): number | undefined {
		return this.channels.get(channelId)?.type;
	}

	/** The guild a channel belongs to. */
	channelGuild(channelId: string): string | undefined {
		return this.channels.get(channelId)?.guildId;
	}

	/** The bot's own roles in a guild, or undefined if it doesn't know them. */
	botRoles(guildId: string): string[] | undefined {
		const g = this.guilds.get(guildId);
		return g && g.available ? g.myRoles : undefined;
	}

	/** Guild-wide permissions (no channel overwrites). undefined: guild unknown. */
	guildPermissions(
		guildId: string,
		userId: string,
		roles: readonly string[],
	): bigint | undefined {
		const g = this.guilds.get(guildId);
		if (!g || !g.available) return undefined;
		if (userId === g.ownerId) return ALL;
		let perms = g.roles.get(guildId)?.permissions ?? 0n; // @everyone
		for (const r of roles) perms |= g.roles.get(r)?.permissions ?? 0n;
		if (perms & PermissionFlagsBits.Administrator) return ALL;
		return perms;
	}

	/**
	 * A member's permissions in a channel, by Discord's rules (owner, Administrator, then the
	 * @everyone, role and member overwrites; a thread uses its parent's). undefined: the
	 * channel or guild isn't known.
	 */
	permissionsFor(
		channelId: string,
		userId: string,
		roles: readonly string[],
	): bigint | undefined {
		let c = this.channels.get(channelId);
		if (c && "parentId" in c) c = this.channels.get(c.parentId);
		if (!c || "parentId" in c) return undefined;
		let perms = this.guildPermissions(c.guildId, userId, roles);
		if (perms === undefined || perms === ALL) return perms;
		const everyone = c.overwrites.find((o) => o.id === c.guildId);
		if (everyone) perms = (perms & ~everyone.deny) | everyone.allow;
		let allow = 0n,
			deny = 0n;
		for (const o of c.overwrites) {
			if (o.type === 0 && o.id !== c.guildId && roles.includes(o.id)) {
				allow |= o.allow;
				deny |= o.deny;
			}
		}
		perms = (perms & ~deny) | allow;
		const member = c.overwrites.find(
			(o) => o.type === 1 && o.id === userId,
		);
		if (member) perms = (perms & ~member.deny) | member.allow;
		return perms;
	}

	/** The bot's own permissions in a channel (Info.myChannelPerms). */
	botPermissionsFor(channelId: string): bigint | undefined {
		const guildId = this.channelGuild(channelId);
		if (!guildId || !this.botId) return undefined;
		const roles = this.botRoles(guildId);
		if (!roles) return undefined;
		return this.permissionsFor(channelId, this.botId, roles);
	}

	/**
	 * Whether the bot outranks a member with these roles (discord.js's member.manageable):
	 * not the owner, not the bot, and the bot's highest role is above theirs (ties go to the
	 * lower id, as Discord sorts them).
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
		const highest = (ids: readonly string[]) => {
			let best: { id: string; position: number } = {
				id: guildId,
				position: g.roles.get(guildId)?.position ?? 0,
			};
			for (const id of ids) {
				const r = g.roles.get(id);
				if (!r) continue;
				if (
					r.position > best.position ||
					(r.position === best.position &&
						BigInt(id) < BigInt(best.id))
				)
					best = { id, position: r.position };
			}
			return best;
		};
		const mine = highest(g.myRoles),
			theirs = highest(roles);
		if (mine.position !== theirs.position)
			return mine.position > theirs.position;
		return BigInt(mine.id) < BigInt(theirs.id);
	}
}
