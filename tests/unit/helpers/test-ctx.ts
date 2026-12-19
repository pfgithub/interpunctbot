// A ctx for unit tests of handlers, made by the framework's createCtx from a runtime of
// fakes: guild state from gateway payloads (a real GuildState), settings with the defaults
// of a fresh guild, and a Discord that records what was sent.

import { DEFAULT_PREFIX } from "../../../src/db/guild-row";
import { GuildState } from "../../../src/transport/guilds";
import type { Core } from "../../../src/transport/core";
import {
	createCtx,
	type Ctx,
	type DiscordFacade,
	type DiscordUser,
	type DocsLookup,
	type FetchedMessage,
	type GuildEmoji,
	type GuildMember,
	type GuildSettings,
	type NewChannel,
	type Runtime,
	type Surface,
	type TextCommandMessage,
} from "../../../src/bot/framework/context";
import type { ElementStore } from "../../../src/bot/framework/elements/store";
import { Collectors } from "../../../src/bot/framework/events";
import type { Feature } from "../../../src/bot/framework/feature";
import type { Text } from "../../../src/bot/framework/markup";
import type { View } from "../../../src/bot/framework/view";
import { asChannelId, asMessageId, asRoleId } from "./ids";
import type { UserId } from "../../../src/lib/snowflake";
import type { ListedMessage } from "../../../src/bot/framework/context";
import { catalogFor } from "../../../src/bot/catalogs";
import { plainOf } from "../../../src/bot/framework";
import { render } from "../../../src/bot/framework/text-tree";

/** Docs with no pages: docs text is shown as written. `overrides` replaces any part. */
export function fakeDocs(overrides: Partial<DocsLookup> = {}): DocsLookup {
	return {
		page: () => undefined,
		body: () => undefined,
		commandPath: () => undefined,
		closestCommand: () => undefined,
		search: () => [],
		toPlain: (text) => render(text),
		notice: () => undefined,
		toDiscord: (text) => text,
		...overrides,
	};
}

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
	scheduled: { kind: string; payload: unknown; in: number; key: string }[];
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
		/** the features ctx.features asks */
		features?: readonly Feature[];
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
		messages?: (Pick<ListedMessage, "id" | "pinned"> &
			Partial<ListedMessage>)[];
		/** what discord.fetchMessage finds */
		fetchable?: FetchedMessage[];
	} = {},
): TestCtx {
	const settings: GuildSettings = {
		loadPrefix: async () => DEFAULT_PREFIX,
		loadManageBotRole: async () => undefined,
		loadFunEnabled: async () => true,
		loadCommandErrors: async () => "always",
		loadUnknownCommands: async () => "always",
		loadAskSkipped: async () => false,
		saveAskSkipped: async () => {},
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
	const discord: DiscordFacade = {
		async send(channelId, msg) {
			sent.push({ channelId, msg });
			return { id: asMessageId(String(sent.length)) };
		},
		async edit(channelId, messageId, msg) {
			edited.push({ channelId, messageId, msg });
		},
		async editText(channelId, messageId, msg) {
			edited.push({ channelId, messageId, msg });
		},
		editInteractionReply: notFaked("editInteractionReply"),
		async fetchGuildName(id) {
			return `server ${id}`;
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
		async messages(channelId, limit, before) {
			calls.push(
				before === undefined
					? ["messages", channelId, limit]
					: ["messages", channelId, limit, before],
			);
			const all = opts.messages ?? [];
			const from =
				before === undefined
					? 0
					: all.findIndex((m) => m.id === before) + 1;
			return all.slice(from, from + limit).map((m) => ({
				authorId: "1" as UserId,
				bot: false,
				content: "",
				...m,
			}));
		},
		async deleteMessages(channelId, messageIds) {
			calls.push(["deleteMessages", channelId, [...messageIds]]);
		},
		async setSlowmode(channelId, seconds, reason) {
			calls.push(["setSlowmode", channelId, seconds, reason]);
		},
		async createForumPost() {
			return { id: asChannelId("f" + createdChannels.length) };
		},
		async createChannel(inGuild, channel) {
			createdChannels.push({ guildId: inGuild, channel });
			return { id: asChannelId("c" + createdChannels.length) };
		},
		fetchChannel: notFaked("fetchChannel"),
		async editChannel(channelId, { name, topic }, reason) {
			// as Discord gets them
			editedChannels.push({
				channelId,
				edit: {
					...(name !== undefined && { name: plainOf(name) }),
					...(topic !== undefined && { topic: plainOf(topic) }),
				},
				reason: reason && plainOf(reason),
			});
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
			return { id: asMessageId("dm" + dms.length) };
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
		async unban(inGuild, userId, reason) {
			calls.push(["unban", inGuild, userId, reason]);
		},
		async roleMemberCounts() {
			return new Map(
				Object.entries(opts.roleMemberCounts ?? {}).map(([id, n]) => [
					asRoleId(id),
					n,
				]),
			);
		},
	};
	const runtime: Runtime = {
		catalog: catalogFor,
		guilds: opts.guilds ?? fakeGuildState("100", []),
		settings: () => settings,
		discord,
		elements:
			opts.elements ??
			// eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- a stand-in that throws on use
			new Proxy({} as ElementStore, {
				get() {
					throw new Error("testCtx: pass `elements` to use elements");
				},
			}),
		docs: opts.docs ?? fakeDocs(),
		reportError: (_guild, _source, e) => collectErrors.push(e),
		ownerIds: [],
		usage: { invocation() {}, result() {}, event() {} },
		collectors,
		async schedule(_guildId, kind, payload, o) {
			scheduled.push({ kind, payload, ...o });
		},
		isScheduled: async (key) => scheduled.some((e) => e.key === key),
		findScheduled: async (_guildId, prefix) =>
			scheduled
				.filter((e) => e.key.startsWith(prefix))
				.map((e) => ({
					key: e.key,
					due: (opts.now ?? 0) + e.in,
					kind: e.kind,
					data: e.payload,
				})),
		cancelScheduled: async (key) => {
			for (let i = scheduled.length - 1; i >= 0; i--)
				if (scheduled[i]!.key === key) scheduled.splice(i, 1);
		},
		now: () => opts.now ?? 0,
		random: () => randoms.shift() ?? Math.random(),
		features: opts.features ?? [],
	};
	return {
		...createCtx(runtime, {
			surface: opts.surface ?? "slash",
			guildId: guildId ?? undefined,
			channelId: opts.channelId ?? "2",
			userId: opts.userId ?? "3",
			roles: opts.roles ?? [],
			userName: opts.userName,
			textMessage: opts.textMessage,
		}),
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
