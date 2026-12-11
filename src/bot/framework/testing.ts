// A ctx for unit tests of handlers: guild state from gateway payloads (a real GuildState),
// settings with the defaults of a fresh guild, and a Discord that records what was sent.

import { GuildState } from "../../transport/guilds";
import type { Core } from "../../transport/core";
import type {
	Ctx,
	DocsLookup,
	GuildEmoji,
	GuildSettings,
	NewChannel,
	Surface,
} from "./context";
import type { ElementStore } from "./elements";
import type { Msg } from "./message";
import { ownGet } from "../../safekeys";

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
	sent: { channelId: string; msg: Msg }[];
	reactions: { channelId: string; messageId: string; emoji: string }[];
	/** channels where typing was shown */
	typing: string[];
	/** the guild's emojis (edited by setEmojiRoles) */
	emojis: GuildEmoji[];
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
		/** the custom emojis Discord has (any guild) */
		emojis?: GuildEmoji[];
		/** docs pages by path: body, and the usage and description summaries */
		docs?: {
			[path: string]: {
				body: string;
				usage?: string;
				description?: string;
			};
		};
		/** text command name → its help page */
		commands?: { [name: string]: string };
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
	const reactions: TestCtx["reactions"] = [];
	const typing: string[] = [];
	const emojis = (opts.emojis ?? []).map((e) => ({ ...e }));
	const findEmoji = (id: string) => {
		const e = emojis.find((x) => x.id === id);
		if (!e) throw new Error("testCtx: unknown emoji " + id);
		return e;
	};
	const createdChannels: TestCtx["createdChannels"] = [];
	const scheduled: TestCtx["scheduled"] = [];
	const guildId = "guildId" in opts ? opts.guildId : "1";
	return {
		surface: opts.surface ?? "slash",
		channelId: opts.channelId ?? "2",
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
			async react(channelId, messageId, emoji) {
				reactions.push({ channelId, messageId, emoji });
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
		docs: docsLookup(opts.docs ?? {}, opts.commands ?? {}),
		now: () => opts.now ?? 0,
		sent,
		reactions,
		typing,
		emojis,
		createdChannels,
		scheduled,
	};
}

/** Docs from a table of pages; DG markup is shown as it is. */
function docsLookup(
	pages: {
		[path: string]: { body: string; usage?: string; description?: string };
	},
	commands: { [name: string]: string },
): DocsLookup {
	const get = (path: string) => ownGet(pages, path);
	return {
		page(path) {
			const p = get(path);
			return (
				p && { usage: p.usage ?? "", description: p.description ?? "" }
			);
		},
		body: (path) => get(path)?.body,
		commandPath: (name) => ownGet(commands, name),
		toDiscord: (dg) => dg,
	};
}
