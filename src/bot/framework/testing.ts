// A ctx for unit tests of handlers: guild state from gateway payloads (a real GuildState),
// settings with the defaults of a fresh guild, and a Discord that records what was sent.

import { GuildState } from "../../transport/guilds";
import type { Core } from "../../transport/core";
import type { Ctx, DocsLookup, GuildSettings, Surface } from "./context";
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
};

export function testCtx(
	opts: {
		surface?: Surface;
		/** null: a DM */
		guildId?: string | null;
		channelId?: string;
		userId?: string;
		roles?: string[];
		guilds?: GuildState;
		settings?: Partial<GuildSettings>;
		elements?: ElementStore;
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
	const guildId = "guildId" in opts ? opts.guildId : "1";
	return {
		surface: opts.surface ?? "slash",
		channelId: opts.channelId ?? "2",
		user: { id: opts.userId ?? "3", roles: opts.roles ?? [] },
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
		},
		elements:
			opts.elements ??
			new Proxy({} as ElementStore, {
				get() {
					throw new Error("testCtx: pass `elements` to use elements");
				},
			}),
		docs: docsLookup(opts.docs ?? {}, opts.commands ?? {}),
		now: () => opts.now ?? 0,
		sent,
		reactions,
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
