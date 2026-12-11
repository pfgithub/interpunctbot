// The ctx a handler gets, and the runtime it is built from.
//
// Handlers read Discord state and settings and cause effects only through the ctx, so they
// don't import the client, the database or each other's globals, and unit tests can hand
// them a fake (testing.ts). The runtime is what the framework itself needs on top: the
// real one is wired in runtime.ts.

import type { GuildState } from "../../transport/guilds";
import type { ElementStore } from "./elements";
import type { Msg } from "./message";
import type { UsageCounter } from "./usage";

/** How the handler was reached. */
export type Surface = "text" | "slash" | "component" | "modal";

/** The guild state the framework and handlers read (src/transport/guilds.ts). */
export type GuildLookup = Pick<
	GuildState,
	| "botUserId"
	| "botRoles"
	| "guildName"
	| "role"
	| "roles"
	| "channel"
	| "guildPermissions"
	| "permissionsFor"
	| "botPermissionsFor"
	| "hasEmoji"
	| "shardOf"
>;

/** A custom emoji of a guild, as Discord has it now. */
export type GuildEmoji = {
	id: string;
	name: string;
	animated: boolean;
	/** the roles that may use it; empty: everyone */
	roles: string[];
};

/**
 * A guild's settings (src/Database.ts: cached per guild). The framework reads these; a
 * feature reads and writes its own through its storage.
 */
export interface GuildSettings {
	getPrefix(): Promise<string>;
	getManageBotRole(): Promise<{ role: string }>;
	getFunEnabled(): Promise<boolean>;
	getCommandErrors(): Promise<"always" | "admins" | "never">;
}

/** The Discord calls handlers may make. Every call goes through the edge's policy. */
export interface DiscordFacade {
	send(channelId: string, msg: Msg): Promise<{ id: string }>;
	react(channelId: string, messageId: string, emoji: string): Promise<void>;
	/** "inter·punct is typing…" in the channel, for about ten seconds */
	typing(channelId: string): Promise<void>;
	emoji(guildId: string, emojiId: string): Promise<GuildEmoji>;
	/** `reason` shows in the server's audit log */
	setEmojiRoles(
		guildId: string,
		emojiId: string,
		roles: readonly string[],
		reason: string,
	): Promise<GuildEmoji>;
}

export interface Ctx {
	readonly surface: Surface;
	readonly channelId: string;
	/** Who ran the command or pressed the button; `roles` is empty outside guilds. */
	readonly user: { readonly id: string; readonly roles: readonly string[] };
	/** The guild and its settings; undefined in DMs. */
	readonly guild:
		{ readonly id: string; readonly settings: GuildSettings } | undefined;
	readonly guilds: GuildLookup;
	readonly discord: DiscordFacade;
	/** Persistent elements' storage, used by `element.create`. */
	readonly elements: ElementStore;
	/** The docs pages, for help. */
	readonly docs: DocsLookup;
	now(): number;
}

/** Docs pages (DG markup until Phase 5), for argument errors and help. */
export interface DocsLookup {
	/** a page's summaries */
	page(path: string): { usage: string; description: string } | undefined;
	/** a page's whole text */
	body(path: string): string | undefined;
	/** the help page of a text command (framework or old router) by any of its names */
	commandPath(name: string): string | undefined;
	toDiscord(dg: string, opts: { slash: boolean; prefix: string }): string;
}

export interface Runtime {
	guilds: GuildLookup;
	settings(guildId: string): GuildSettings;
	discord: DiscordFacade;
	elements: ElementStore;
	docs: DocsLookup;
	/** src/fancy/lib/report_error.ts */
	reportError(
		guildId: string,
		source: string,
		error: unknown,
		context: {
			channel_id?: string;
			user_id?: string;
			route?: string;
			error_code?: string;
		},
	): void;
	/** bot_owner: the hosters (config `owners`) */
	ownerIds: readonly string[];
	usage: UsageCounter;
	now(): number;
}

export function makeCtx(
	runtime: Runtime,
	at: {
		surface: Surface;
		guildId: string | undefined;
		channelId: string;
		userId: string;
		roles: readonly string[];
	},
): Ctx {
	return {
		surface: at.surface,
		channelId: at.channelId,
		user: { id: at.userId, roles: at.roles },
		guild:
			at.guildId === undefined
				? undefined
				: { id: at.guildId, settings: runtime.settings(at.guildId) },
		guilds: runtime.guilds,
		discord: runtime.discord,
		elements: runtime.elements,
		docs: runtime.docs,
		now: () => runtime.now(),
	};
}
