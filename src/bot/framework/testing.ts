// A ctx for unit tests of handlers: guild state from gateway payloads (a real GuildState),
// settings with the defaults of a fresh guild, and a Discord that records what was sent.

import { GuildState } from "../../transport/guilds";
import type { Core } from "../../transport/core";
import type {
	Ctx,
	DocsLookup,
	GuildSettings,
	NewChannel,
	Surface,
} from "./context";
import { collectFor } from "./context";
import type { ElementStore } from "./elements";
import { Collectors } from "./events";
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
	emit("READY", { user: { id: botId }, guilds: [] });
	for (const g of guilds) emit("GUILD_CREATE", g);
	return state;
}

export type TestCtx = Ctx & {
	sent: { channelId: string; msg: View }[];
	/** the other Discord calls, in order: method name and arguments */
	calls: [string, ...unknown[]][];
	/** where ctx.collect collects: feed it reactionAdded / messageCreated */
	collectors: Collectors;
	/** what collector callbacks threw */
	collectErrors: unknown[];
	edited: { channelId: string; messageId: string; msg: View }[];
	reactions: { channelId: string; messageId: string; emoji: string }[];
	/** created channels get ids "c1", "c2", … */
	createdChannels: { guildId: string; channel: NewChannel }[];
	scheduled: { kind: string; payload: unknown; in: number; search: string }[];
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
		/** default: no pages */
		docs?: DocsLookup;
		now?: number;
	} = {},
): TestCtx {
	const settings: GuildSettings = {
		getPrefix: async () => "ip!",
		getManageBotRole: async () => ({ role: "" }),
		getFunEnabled: async () => true,
		getCommandErrors: async () => "always",
		...opts.settings,
	};
	const sent: TestCtx["sent"] = [];
	const edited: TestCtx["edited"] = [];
	const reactions: TestCtx["reactions"] = [];
	const createdChannels: TestCtx["createdChannels"] = [];
	const scheduled: TestCtx["scheduled"] = [];
	const calls: TestCtx["calls"] = [];
	const collectors = new Collectors();
	const collectErrors: unknown[] = [];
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
			async react(channelId, messageId, emoji) {
				reactions.push({ channelId, messageId, emoji });
			},
			async removeReaction(...args) {
				calls.push(["removeReaction", ...args]);
			},
			async typing(...args) {
				calls.push(["typing", ...args]);
			},
			async createChannel(inGuild, channel) {
				createdChannels.push({ guildId: inGuild, channel });
				return { id: "c" + createdChannels.length };
			},
			async fetchChannel() {
				throw new Error("testCtx: fetchChannel isn't faked");
			},
		},
		elements:
			opts.elements ??
			new Proxy({} as ElementStore, {
				get() {
					throw new Error("testCtx: pass `elements` to use elements");
				},
			}),
		async schedule(event, payload, o) {
			if (guildId == null) throw new Error("schedule: not in a guild");
			scheduled.push({ kind: event.kind, payload, ...o });
		},
		docs: opts.docs ?? { page: () => undefined, toDiscord: (dg) => dg },
		collect: collectFor(
			{
				collectors,
				reportError: (_guild, _source, e) => collectErrors.push(e),
			},
			guildId ?? undefined,
			ctxChannel,
		),
		now: () => opts.now ?? 0,
		sent,
		calls,
		collectors,
		collectErrors,
		edited,
		reactions,
		createdChannels,
		scheduled,
	};
}
