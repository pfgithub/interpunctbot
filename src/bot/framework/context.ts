// The ctx a handler gets, and the runtime it is built from.
//
// Handlers read Discord state and settings and cause effects only through the ctx, so they
// don't import the client, the database or each other's globals, and unit tests can hand
// them a fake (testing.ts). The runtime is what the framework itself needs on top: the
// real one is wired in runtime.ts.

import type { GuildState, Overwrite } from "../../transport/guilds";
import type { ElementStore } from "./elements";
import type { Input } from "./input";
import type { Text } from "./markup";
import type { View } from "./view";
import { schedule, type ScheduleOpts, type TimedEvent } from "./timers";
import type { UsageCounter } from "./usage";

/** How the handler was reached. */
export type Surface = "text" | "slash" | "component" | "modal";

/** The guild state the framework and handlers read (src/transport/guilds.ts). */
export type GuildLookup = Pick<
	GuildState,
	| "botUserId"
	| "botRoles"
	| "guildName"
	| "memberCount"
	| "role"
	| "roles"
	| "channel"
	| "guildChannels"
	| "overwrites"
	| "guildPermissions"
	| "permissionsFor"
	| "botPermissionsFor"
	| "systemChannel"
	| "hasEmoji"
	| "shardOf"
	| "size"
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

/** A channel to create (POST /guilds/:guild/channels). */
export type NewChannel = {
	name: string;
	/** discord-api-types ChannelType */
	type: number;
	parentId?: string;
	topic?: string;
	overwrites?: readonly Overwrite[];
};

/** A channel as Discord has it now (GET /channels/:channel). */
export type FetchedChannel = {
	id: string;
	/** undefined for a DM */
	guildId: string | undefined;
	type: number;
	name: string | undefined;
	topic: string | undefined;
};

/** A message as Discord has it now (GET /channels/:channel/messages/:message). */
export type FetchedMessage = {
	id: string;
	channelId: string;
	authorId: string;
	content: string;
	/**
	 * each reaction's emoji (unicode, or `name:id`) and how many reacted with it (set by
	 * the runtime; fakes may leave it out)
	 */
	reactions?: { emoji: string; count: number }[];
};

/** A Discord user as Discord has them now (GET /users/:user). */
export type DiscordUser = {
	id: string;
	username: string;
	/** the display name they chose; undefined if they have none */
	globalName: string | undefined;
	/** "0" for users with a unique username (set by the runtime; fakes may leave it out) */
	discriminator?: string;
	/** their avatar, or the default one, on Discord's CDN (as discord.js's displayAvatarURL) */
	avatarUrl?: string;
};

/** A guild member as Discord has them now (GET /guilds/:guild/members/:user). */
export type GuildMember = {
	user: DiscordUser;
	/** their nickname in this server */
	nick: string | undefined;
	/** when they joined the server (ms) */
	joinedAt: number;
};

/** The Discord calls handlers may make. Every call goes through the edge's policy. */
export interface DiscordFacade {
	send(channelId: string, view: View): Promise<{ id: string }>;
	/**
	 * Edits a message the bot sent. A layout replaces a legacy message (its content and
	 * embeds are cleared); a legacy message can't replace a layout (Discord refuses it).
	 */
	edit(channelId: string, messageId: string, view: View): Promise<void>;
	/** Edits only a message's text: its embeds, attachments and components stay. */
	editText(channelId: string, messageId: string, text: Text): Promise<void>;
	/** undefined if it doesn't exist (any more) or the bot can't read it */
	fetchMessage(
		channelId: string,
		messageId: string,
	): Promise<FetchedMessage | undefined>;
	/** `emoji`: a unicode emoji or a custom one as `name:id` */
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
	/** the channel's latest messages, newest first (`limit` at most 100) */
	messages(
		channelId: string,
		limit: number,
	): Promise<{ id: string; pinned: boolean }[]>;
	/**
	 * Several in one bulk delete (Discord refuses messages older than two weeks there),
	 * one on its own, none without a call.
	 */
	deleteMessages(
		channelId: string,
		messageIds: readonly string[],
	): Promise<void>;
	/** `reason` goes to the server's audit log */
	setSlowmode(
		channelId: string,
		seconds: number,
		reason: string,
	): Promise<void>;
	createChannel(
		guildId: string,
		channel: NewChannel,
	): Promise<{ id: string }>;
	/** undefined if the channel doesn't exist (any more) */
	fetchChannel(channelId: string): Promise<FetchedChannel | undefined>;
	/** `reason` goes to the server's audit log */
	editChannel(
		channelId: string,
		edit: { name?: string; topic?: string },
		reason?: string,
	): Promise<void>;
	deleteChannel(channelId: string, reason?: string): Promise<void>;
	/** the first `limit` (at most 100) users who reacted with `emoji` */
	reactionUsers(
		channelId: string,
		messageId: string,
		emoji: string,
		limit: number,
	): Promise<string[]>;
	/** takes away `userId`'s reaction (the bot needs Manage Messages for others') */
	removeReaction(
		channelId: string,
		messageId: string,
		emoji: string,
		userId: string,
	): Promise<void>;
	/** Sends a DM (opening the DM channel first). */
	dm(userId: string, view: View): Promise<{ id: string }>;
	/** undefined if the user isn't a member of the guild */
	member(guildId: string, userId: string): Promise<GuildMember | undefined>;
	/** undefined if Discord has no such user */
	user(userId: string): Promise<DiscordUser | undefined>;
	/** how many members have each role (roles nobody has may be missing) */
	roleMemberCounts(guildId: string): Promise<ReadonlyMap<string, number>>;
}

/** A file attached to a message. */
export type Attachment = {
	readonly url: string;
	readonly filename: string;
	readonly contentType: string | undefined;
};

/** A text command's own message, for what a command reads beyond its arguments. */
export type TextCommandMessage = {
	readonly id: string;
	/** the whole message, prefix and command name included */
	readonly content: string;
	readonly attachments: readonly Attachment[];
};

export interface Ctx {
	readonly surface: Surface;
	readonly channelId: string;
	/**
	 * Who ran the command or pressed the button; `roles` is empty outside guilds, `name`
	 * (their username) is known on interactions, `displayName` (the name the server shows:
	 * nickname, else display name, else username) on text commands.
	 */
	readonly user: {
		readonly id: string;
		readonly roles: readonly string[];
		readonly name?: string;
		readonly displayName?: string;
	};
	/** The guild and its settings; undefined in DMs. */
	readonly guild:
		{ readonly id: string; readonly settings: GuildSettings } | undefined;
	readonly guilds: GuildLookup;
	readonly discord: DiscordFacade;
	/** Persistent elements' storage, used by `element.create`. */
	readonly elements: ElementStore;
	/** the command's message, on the text surface only */
	readonly textMessage?: TextCommandMessage;
	/** what a select press or modal submit carries; undefined on other surfaces */
	readonly input?: Input;
	/** Runs `event` later with `payload` (timers.ts); only in a guild. */
	schedule<P>(
		event: TimedEvent<P>,
		payload: P,
		opts: ScheduleOpts,
	): Promise<void>;
	/** Whether an event with this `search` is waiting to run (timers.ts). */
	isScheduled(search: string): Promise<boolean>;
	/** The docs pages, for help and for answers that quote one (docsError) */
	readonly docs: DocsLookup;
	now(): number;
}

/** Docs pages (DG markup until Phase 5), for argument errors, help and docsError. */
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
	/** Queues a timed event (src/fancy/lib/TimedEventsAt2.ts); `data` is stored as JSON. */
	schedule(
		guildId: string,
		kind: string,
		data: unknown,
		opts: ScheduleOpts,
	): Promise<void>;
	/**
	 * Whether a stored event or one of this process's timers with this search is waiting
	 * (another process's timers aren't seen).
	 */
	isScheduled(search: string): Promise<boolean>;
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
		textMessage?: TextCommandMessage;
		input?: Input;
		userName?: string;
		displayName?: string;
	},
): Ctx {
	return {
		surface: at.surface,
		channelId: at.channelId,
		user: {
			id: at.userId,
			roles: at.roles,
			name: at.userName,
			displayName: at.displayName,
		},
		guild:
			at.guildId === undefined
				? undefined
				: { id: at.guildId, settings: runtime.settings(at.guildId) },
		guilds: runtime.guilds,
		discord: runtime.discord,
		elements: runtime.elements,
		textMessage: at.textMessage,
		...(at.input && { input: at.input }),
		schedule: (event, payload, opts) =>
			schedule(runtime, at.guildId, event, payload, opts),
		isScheduled: (search) => runtime.isScheduled(search),
		docs: runtime.docs,
		now: () => runtime.now(),
	};
}
