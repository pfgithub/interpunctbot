// A ctx for unit tests of handlers: guild state from gateway payloads (a real GuildState),
// settings with the defaults of a fresh guild, and a Discord that records what was sent.

import { DEFAULT_PREFIX } from "../../db/guild-row";
import { GuildState } from "../../transport/guilds";
import type { Core } from "../../transport/core";
import type {
	Ctx,
	DiscordUser,
	DocsLookup,
	FetchedMessage,
	GuildEmoji,
	GuildMember,
	GuildSettings,
	NewChannel,
	Surface,
	TextCommandMessage,
} from "./context";
import { collectFor } from "./context";
import type { ElementStore } from "./elements";
import { Collectors } from "./events";
import type { Text } from "./markup";
import type { View } from "./view";

/** A GuildState fed with a READY for `botId` and one GUILD_CREATE per payload. */
export function fakeGuildState(botId: string, guilds: unknown[]): GuildState {
	const handlers = new Map<string, ((ev: unknown) => void)[]>();
	const core = {
		on(event: string, fn: (ev: unknown) => void) {
			handlers.set(event, [...(handlers.get(event) ?? []), fn]);
		},
	} as unknown as Core;
	const state = new GuildState(core);
	const emit = (event: string, data: unknown) => {
		for (const fn of handlers.get(event) ?? []) fn({ data, shardId: 0 });
	};
	emit("READY", {
		user: { id: botId },
		application: { id: botId },
		guilds: [],
	});
	for (const g of guilds) emit("GUILD_CREATE", g);
	return state;
}

export type TestCtx = Ctx & {
	sent: { channelId: string; msg: View }[];
	/** where ctx.collect collects: feed it reactionAdded / messageCreated */
	collectors: Collectors;
	/** what collector callbacks threw */
	collectErrors: unknown[];
	edited: { channelId: string; messageId: string; msg: View | Text }[];
	reactions: { channelId: string; messageId: string; emoji: string }[];
	/** channels where typing was shown */
	typing: string[];
	/** the guild's emojis (edited by setEmojiRoles) */
	emojis: GuildEmoji[];
	/** the other Discord calls, in order: method name and arguments */
	calls: [string, ...unknown[]][];
	/** created channels get ids "c1", "c2", … */
	createdChannels: { guildId: string; channel: NewChannel }[];
	dms: { userId: string; msg: View }[];
	scheduled: { kind: string; payload: unknown; in: number; search: string }[];
	editedChannels: {
		channelId: string;
		edit: { name?: string; topic?: string };
		reason?: string;
	}[];
	deletedChannels: string[];
	removedReactions: {
		channelId: string;
		messageId: string;
		emoji: string;
		userId: string;
	}[];
};

export function testCtx(
	opts: {
		surface?: Surface;
		/** null: a DM */
		guildId?: string | null;
		channelId?: string;
		userId?: string;
		userName?: string;
		roles?: string[];
		guilds?: GuildState;
		settings?: Partial<GuildSettings>;
		elements?: ElementStore;
		/** the custom emojis Discord has (any guild) */
		emojis?: GuildEmoji[];
		/** default: no pages */
		docs?: DocsLookup;
		now?: number;
		/** ctx.random's numbers, in turn (then Math.random) */
		random?: number[];
		/** what `discord.user` and `discord.member` find, by user id and guild id + user id */
		users?: { [id: string]: DiscordUser };
		members?: { [guildAndUser: `${string}/${string}`]: GuildMember };
		/** what `discord.roleMemberCounts` answers, by role id */
		roleMemberCounts?: { [roleId: string]: number };
		textMessage?: TextCommandMessage;
		/** what `discord.messages` answers, newest first */
		messages?: { id: string; pinned: boolean }[];
		/** what discord.fetchMessage finds */
		fetchable?: FetchedMessage[];
	} = {},
): TestCtx {
	const settings: GuildSettings = {
		getPrefix: async () => DEFAULT_PREFIX,
		getManageBotRole: async () => undefined,
		getFunEnabled: async () => true,
		getCommandErrors: async () => "always",
		...opts.settings,
	};
	const sent: TestCtx["sent"] = [];
	const edited: TestCtx["edited"] = [];
	const reactions: TestCtx["reactions"] = [];
	const typing: string[] = [];
	const emojis = (opts.emojis ?? []).map((e) => ({ ...e }));
	const findEmoji = (id: string) => {
		const e = emojis.find((x) => x.id === id);
		if (!e) throw new Error("testCtx: unknown emoji " + id);
		return e;
	};
	const calls: TestCtx["calls"] = [];
	const createdChannels: TestCtx["createdChannels"] = [];
	const dms: TestCtx["dms"] = [];
	const randoms = [...(opts.random ?? [])];
	const scheduled: TestCtx["scheduled"] = [];
	const collectors = new Collectors();
	const collectErrors: unknown[] = [];
	const editedChannels: TestCtx["editedChannels"] = [];
	const deletedChannels: TestCtx["deletedChannels"] = [];
	const removedReactions: TestCtx["removedReactions"] = [];
	const notFaked = (what: string) => async () => {
		throw new Error(`testCtx: ${what} isn't faked`);
	};
	const guildId = "guildId" in opts ? opts.guildId : "1";
	const ctxChannel = opts.channelId ?? "2";
	return {
		surface: opts.surface ?? "slash",
		channelId: ctxChannel,
		user: {
			id: opts.userId ?? "3",
			roles: opts.roles ?? [],
			name: opts.userName,
		},
		guild: guildId == null ? undefined : { id: guildId, settings },
		guilds: opts.guilds ?? fakeGuildState("100", []),
		discord: {
			async send(channelId, msg) {
				sent.push({ channelId, msg });
				return { id: String(sent.length) };
			},
			async edit(channelId, messageId, msg) {
				edited.push({ channelId, messageId, msg });
			},
			async editText(channelId, messageId, msg) {
				edited.push({ channelId, messageId, msg });
			},
			async fetchMessage(channelId, messageId) {
				return opts.fetchable?.find(
					(m) => m.id === messageId && m.channelId === channelId,
				);
			},
			async react(channelId, messageId, emoji) {
				reactions.push({ channelId, messageId, emoji });
			},
			async unreact(channelId, messageId, emoji) {
				calls.push(["unreact", channelId, messageId, emoji]);
			},
			async typing(channelId) {
				typing.push(channelId);
			},
			emoji: async (_guildId, id) => ({ ...findEmoji(id) }),
			async setEmojiRoles(_guildId, id, roles) {
				const e = findEmoji(id);
				e.roles = [...roles];
				return { ...e };
			},
			async messages(channelId, limit) {
				calls.push(["messages", channelId, limit]);
				return (opts.messages ?? []).slice(0, limit);
			},
			async deleteMessages(channelId, messageIds) {
				calls.push(["deleteMessages", channelId, [...messageIds]]);
			},
			async setSlowmode(channelId, seconds, reason) {
				calls.push(["setSlowmode", channelId, seconds, reason]);
			},
			async createChannel(inGuild, channel) {
				createdChannels.push({ guildId: inGuild, channel });
				return { id: "c" + createdChannels.length };
			},
			fetchChannel: notFaked("fetchChannel"),
			async editChannel(channelId, edit, reason) {
				editedChannels.push({ channelId, edit, reason });
			},
			async deleteChannel(channelId) {
				deletedChannels.push(channelId);
			},
			reactionUsers: notFaked("reactionUsers"),
			async removeReaction(channelId, messageId, emoji, userId) {
				removedReactions.push({ channelId, messageId, emoji, userId });
			},
			async dm(userId, msg) {
				dms.push({ userId, msg });
				return { id: "dm" + dms.length };
			},
			async member(inGuild, userId) {
				return new Map(Object.entries(opts.members ?? {})).get(
					`${inGuild}/${userId}`,
				);
			},
			async user(userId) {
				return new Map(Object.entries(opts.users ?? {})).get(userId);
			},
			async addRole(inGuild, userId, roleId, reason) {
				calls.push(["addRole", inGuild, userId, roleId, reason]);
			},
			async removeRole(inGuild, userId, roleId, reason) {
				calls.push(["removeRole", inGuild, userId, roleId, reason]);
			},
			async ban(inGuild, userId, reason) {
				calls.push(["ban", inGuild, userId, reason]);
			},
			async roleMemberCounts() {
				return new Map(Object.entries(opts.roleMemberCounts ?? {}));
			},
		},
		elements:
			opts.elements ??
			// eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- a stand-in that throws on use
			new Proxy({} as ElementStore, {
				get() {
					throw new Error("testCtx: pass `elements` to use elements");
				},
			}),
		textMessage: opts.textMessage,
		async schedule(event, payload, o) {
			if (guildId == null) throw new Error("schedule: not in a guild");
			scheduled.push({ kind: event.kind, payload, ...o });
		},
		isScheduled: async (search) =>
			scheduled.some((e) => e.search === search),
		docs: opts.docs ?? {
			page: () => undefined,
			body: () => undefined,
			commandPath: () => undefined,
			search: () => [],
			toDiscord: (dg) => dg,
		},
		collect: collectFor(
			{
				collectors,
				reportError: (_guild, _source, e) => collectErrors.push(e),
			},
			guildId ?? undefined,
			ctxChannel,
		),
		now: () => opts.now ?? 0,
		random: () => randoms.shift() ?? Math.random(),
		sent,
		collectors,
		collectErrors,
		edited,
		reactions,
		typing,
		emojis,
		calls,
		createdChannels,
		dms,
		scheduled,
		editedChannels,
		deletedChannels,
		removedReactions,
	};
}
