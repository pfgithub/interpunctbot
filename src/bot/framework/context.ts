// The ctx a handler gets, and the runtime it is built from.
//
// Handlers read Discord state and settings and cause effects only through the ctx, so they
// don't import the client, the database or each other's globals, and unit tests can hand
// them a fake (testing.ts). The runtime is what the framework itself needs on top: the
// real one is wired in runtime.ts.

import type { GuildState } from "../../transport/guilds";
import type { ElementStore } from "./elements";
import type { Input } from "./input";
import type { View } from "./view";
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
>;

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
	send(channelId: string, view: View): Promise<{ id: string }>;
	/**
	 * Edits a message the bot sent. A layout replaces a legacy message (its content and
	 * embeds are cleared); a legacy message can't replace a layout (Discord refuses it).
	 */
	edit(channelId: string, messageId: string, view: View): Promise<void>;
	react(channelId: string, messageId: string, emoji: string): Promise<void>;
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
	/** what a select press or modal submit carries; undefined on other surfaces */
	readonly input?: Input;
	now(): number;
}

/** Docs pages (DG markup until Phase 5), for argument errors. */
export interface DocsLookup {
	page(path: string): { usage: string; description: string } | undefined;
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
		input?: Input;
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
		...(at.input && { input: at.input }),
		now: () => runtime.now(),
	};
}
