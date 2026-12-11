// What discord.js caches (Phase 6 "cache diet"; measured in plans/progress/p6-transport.md).
//
// - Messages: only the bot's own (games and votes read the reactions on them), swept an
//   hour after their last change. Other messages arrive as events; reactions on them arrive
//   as partials and handlers fetch what they need (Partials.Message).
// - Members and users: kept while the user was active in the last ACTIVE_MS (sent or was
//   mentioned in a message, reacted, used an interaction, joined or was updated), and the
//   bot's own. Everything else is swept every SWEEP_S, so a member list fetched once
//   (ip!stats-style role counts fetch every member) or the members of every small guild's
//   GUILD_CREATE don't stay forever. A handler that is running has just seen its user, so
//   the member it reads isn't swept under it.
// - Guilds, channels, roles, emojis: kept (permission checks and settings read them).
// - Nothing reads presences, voice states, stickers, invites, bans, thread members,
//   scheduled events, stage instances, automod rules or application commands.

import * as Discord from "discord.js";

const SWEEP_S = +(process.env.INTERPUNCT_CACHE_SWEEP_S ?? 600);
const ACTIVE_MS = +(process.env.INTERPUNCT_CACHE_ACTIVE_S ?? 1800) * 1000;

/** user id → last time they were active (ms) */
const lastSeen = new Map<string, number>();

function seen(id: unknown): void {
	if (typeof id === "string") lastSeen.set(id, Date.now());
}

function activeRecently(id: string, now: number): boolean {
	const t = lastSeen.get(id);
	return t !== undefined && now - t < ACTIVE_MS;
}

type UserRef = { id?: unknown } | null | undefined;
/** The fields of a gateway payload that noteActivity reads (all optional: payloads differ by event). */
type RawPacket = {
	t?: string | null;
	d?: {
		author?: UserRef;
		mentions?: unknown;
		interaction_metadata?: { user?: UserRef } | null;
		user_id?: unknown;
		member?: { user?: UserRef } | null;
		user?: UserRef;
		data?: { resolved?: { users?: Record<string, unknown> } } | null;
	} | null;
};

/** Marks the users a gateway event is about as active. Call for every packet, before discord.js handles it. */
export function noteActivity(packet: RawPacket): void {
	const d = packet.d;
	if (!d || typeof d !== "object") return;
	switch (packet.t) {
		case "MESSAGE_CREATE":
		case "MESSAGE_UPDATE":
			seen(d.author?.id);
			if (Array.isArray(d.mentions))
				for (const m of d.mentions as UserRef[]) seen(m?.id);
			if (d.interaction_metadata?.user?.id)
				seen(d.interaction_metadata.user.id);
			break;
		case "MESSAGE_REACTION_ADD":
		case "MESSAGE_REACTION_REMOVE":
			seen(d.user_id);
			break;
		case "INTERACTION_CREATE":
			seen(d.member?.user?.id ?? d.user?.id);
			if (d.data?.resolved?.users)
				for (const id of Object.keys(d.data.resolved.users)) seen(id);
			break;
		case "GUILD_MEMBER_ADD":
		case "GUILD_MEMBER_UPDATE":
			seen(d.user?.id);
			break;
	}
}

/** The client options for caching: pass into new Discord.Client({...cacheOptions()}). */
export function cacheOptions(): Pick<
	Discord.ClientOptions,
	"makeCache" | "sweepers"
> {
	const isMine = (m: Discord.Message) =>
		m.author?.id !== undefined && m.author.id === m.client.user?.id;
	return {
		makeCache: Discord.Options.cacheWithLimits({
			...Discord.Options.DefaultMakeCacheSettings,
			MessageManager: { maxSize: 0, keepOverLimit: isMine },
			PresenceManager: 0,
			VoiceStateManager: 0,
			GuildStickerManager: 0,
			GuildInviteManager: 0,
			GuildBanManager: 0,
			GuildScheduledEventManager: 0,
			StageInstanceManager: 0,
			ThreadMemberManager: 0,
			AutoModerationRuleManager: 0,
			ApplicationCommandManager: 0,
		}),
		sweepers: {
			...Discord.Options.DefaultSweeperSettings,
			// the bot's own messages, an hour after their last edit
			messages: { interval: 900, lifetime: 3600 },
			guildMembers: {
				interval: SWEEP_S,
				filter: () => {
					const now = Date.now();
					return (member: Discord.GuildMember) =>
						member.id !== member.client.user?.id &&
						!activeRecently(member.id, now);
				},
			},
			users: {
				interval: SWEEP_S,
				filter: () => {
					const now = Date.now();
					for (const [id, t] of lastSeen)
						if (now - t >= ACTIVE_MS) lastSeen.delete(id);
					return (user: Discord.User) =>
						user.id !== user.client.user?.id &&
						!activeRecently(user.id, now);
				},
			},
		},
	};
}
