// The fake Discord's world: ids, permissions, users, guilds, channels, roles, members and
// messages, and how they look on the wire.

import {
	ChannelType,
	MessageType,
	OverwriteType,
	PermissionFlagsBits as P,
} from "discord-api-types/v10";
import type { FakeDiscord } from "../fake-discord.ts";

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
const DEFAULT_EVERYONE =
	P.ViewChannel |
	P.SendMessages |
	P.ReadMessageHistory |
	P.AddReactions |
	P.EmbedLinks |
	P.AttachFiles |
	P.UseExternalEmojis |
	P.CreateInstantInvite |
	P.ChangeNickname;

/** What an id names, for redact() and the demo: its kind and readable name. */
export type FakeName = {
	kind: "user" | "role" | "channel" | "dm" | "emoji" | "guild";
	name: string;
};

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
	type: OverwriteType;
	allow: bigint;
	deny: bigint;
};
export type FakeChannel = {
	id: string;
	guild_id: string;
	name: string;
	type: ChannelType;
	position: number;
	permission_overwrites: FakeOverwrite[];
	last_message_id: string | null;
	/** a guild channel's category */
	parent_id?: string;
	topic?: string;
	/** slowmode, in seconds */
	rate_limit_per_user?: number;
	/** a DM channel's other user */
	recipient?: FakeUser;
};
/** A file stored on a message (FakeDiscord.uploads). */
type FakeAttachment = {
	id: string;
	filename: string;
	size: number;
	url: string;
	proxy_url: string;
	/** attachment flags: a spoiler (8), content scanning's marks (16, 64, 128) */
	flags?: number;
	/** its alt text */
	description?: string;
};
/** A custom emoji of a guild (addEmoji). */
export type FakeEmoji = {
	id: string;
	name: string;
	roles: string[];
	animated?: boolean;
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
	type: MessageType;
	pinned: boolean;
	timestamp: string;
	edited_timestamp: string | null;
	embeds: unknown[];
	attachments: FakeAttachment[];
	components: unknown[];
	mentions: unknown[];
	mention_roles: string[];
	reactions: { emoji: string; user_ids: string[] }[];
	flags: number;
	message_reference?: unknown;
	deleted: boolean;
};

export class FakeGuild {
	readonly id: string;
	readonly channels: FakeChannel[] = [];
	readonly roles: FakeRole[] = [];
	readonly members = new Map<string, FakeMember>();
	/** banned user ids (PUT and DELETE /guilds/:guild/bans/:user) */
	readonly bans = new Set<string>();
	/** custom emojis (addEmoji); GUILD_CREATE carries them */
	emojis: FakeEmoji[] = [];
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
		discord.names.set(this.id, { kind: "guild", name });
		this.roles.push({
			id: this.id,
			name: "@everyone",
			permissions: DEFAULT_EVERYONE,
			position: 0,
		});
		this.addMember(owner);
	}

	/** The bot's own role, which createGuild gives it ("inter·punct"). */
	get botRole(): FakeRole {
		if (!this.ownBotRole) throw new Error("the guild has no bot role");
		return this.ownBotRole;
	}
	/** set by createGuild */
	ownBotRole: FakeRole | undefined;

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
		this.discord.names.set(role.id, { kind: "role", name });
		if (this.delivered)
			this.discord.dispatch("GUILD_ROLE_CREATE", {
				guild_id: this.id,
				role: roleToApi(role),
			});
		return role;
	}

	/**
	 * Changes a role as Discord would (moved, made an integration's): the bot hears of it by
	 * GUILD_ROLE_UPDATE once the guild is delivered. Before that, setting the fields is
	 * enough: the guild arrives with them.
	 */
	updateRole(
		role: FakeRole,
		changes: Partial<
			Pick<
				FakeRole,
				"position" | "managed" | "name" | "mentionable" | "permissions"
			>
		>,
	): void {
		Object.assign(role, changes);
		if (this.delivered)
			this.discord.dispatch("GUILD_ROLE_UPDATE", {
				guild_id: this.id,
				role: roleToApi(role),
			});
	}

	/** Allow anyone to @mention the role (or not); GUILD_ROLE_UPDATE once delivered. */
	setRoleMentionable(role: FakeRole, mentionable: boolean): void {
		this.updateRole(role, { mentionable });
	}

	/** The role's server-wide permissions; GUILD_ROLE_UPDATE once delivered. */
	setRolePermissions(role: FakeRole, permissions: bigint): void {
		this.updateRole(role, { permissions });
	}

	/** `id`: a fixed id, for rows seeded before the bot starts (useBot's beforeStart). */
	addChannel(
		name: string,
		opts: {
			overwrites?: FakeOverwrite[];
			type?: ChannelType;
			parent_id?: string;
			topic?: string;
			id?: string;
		} = {},
	): FakeChannel {
		const channel: FakeChannel = {
			id: opts.id ?? snowflake(),
			guild_id: this.id,
			name,
			type: opts.type ?? ChannelType.GuildText,
			position: this.channels.length,
			permission_overwrites: opts.overwrites ?? [],
			last_message_id: null,
			// set before CHANNEL_CREATE goes out, so the event carries them
			...(opts.parent_id ? { parent_id: opts.parent_id } : {}),
			...(opts.topic ? { topic: opts.topic } : {}),
		};
		this.channels.push(channel);
		this.discord.channels.set(channel.id, channel);
		this.discord.names.set(channel.id, { kind: "channel", name });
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

	/**
	 * A member changes a channel's type in Discord's own settings, like an announcement
	 * channel back to a text channel (CHANNEL_UPDATE).
	 */
	setChannelType(channel: FakeChannel, type: number): void {
		channel.type = type;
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

	/** A new user (discord.createUser) who is a member, with `roles`; after delivery, a join. */
	addUser(username: string, roles: FakeRole[] = []): FakeUser {
		const user = this.discord.createUser(username);
		this.addMember(user, roles);
		return user;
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
				o.type === OverwriteType.Role &&
				o.id !== this.id &&
				member.roles.includes(o.id)
			) {
				allow |= o.allow;
				deny |= o.deny;
			}
		}
		perms = (perms & ~deny) | allow;
		apply(
			ow.find((o) => o.type === OverwriteType.Member && o.id === userId),
		);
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
			emojis: this.emojis.map(emojiToApi),
			stickers: [],
			roles: this.roles.map(roleToApi),
			joined_at: new Date().toISOString(),
			large: false,
			unavailable: false,
			member_count: this.members.size,
			members: [...this.members.values()].map(memberToApi),
			// a GUILD_CREATE's channels leave out the guild_id it already has
			channels: this.channels.map((c) =>
				channelToApi(c, { inGuildCreate: true }),
			),
			threads: [],
			presences: [],
			voice_states: [],
			stage_instances: [],
			guild_scheduled_events: [],
		};
	}
}

/** The fields a channel has only when set (slowmode, topic, category). */
export function pickChannelExtras(c: FakeChannel): Record<string, unknown> {
	return {
		...(c.rate_limit_per_user !== undefined
			? { rate_limit_per_user: c.rate_limit_per_user }
			: {}),
		...(c.topic !== undefined ? { topic: c.topic } : {}),
		...(c.parent_id !== undefined ? { parent_id: c.parent_id } : {}),
	};
}

/** A custom emoji as Discord sends it. */
export function emojiToApi(e: FakeEmoji) {
	return {
		id: e.id,
		name: e.name,
		roles: e.roles,
		require_colons: true,
		managed: false,
		animated: e.animated ?? false,
		available: true,
	};
}

export function roleToApi(r: FakeRole) {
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
export function memberToApi(m: FakeMember) {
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
export function channelToApi(
	c: FakeChannel,
	opts: { inGuildCreate?: boolean } = {},
): Record<string, unknown> {
	if (c.type === ChannelType.DM)
		return {
			id: c.id,
			type: ChannelType.DM,
			last_message_id: c.last_message_id,
			recipients: [c.recipient],
		};
	return {
		id: c.id,
		type: c.type,
		...(opts.inGuildCreate ? {} : { guild_id: c.guild_id }),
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
