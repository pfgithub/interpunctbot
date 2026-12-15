// The ctx a handler gets, and the runtime it is built from.
//
// Handlers read Discord state and settings and cause effects only through the ctx, so they
// don't import the client, the database or each other's globals, and unit tests can hand
// them a fake (tests/unit/test-ctx.ts). The runtime is what the framework itself needs on top: the
// real one is wired in runtime.ts.

import type * as d from "discord-api-types/v10";
import type {
	ChannelId,
	GuildId,
	MessageId,
	RoleId,
	UserId,
} from "../../lib/snowflake";
import type { Ask } from "../../db/skipped-asks";
import type { GuildState, Overwrite } from "../../transport/guilds";
import type { EventMetric } from "../../observability/command-usage";
import type { ElementStore } from "./elements";
import type { Collector, Collectors } from "./events";
import type { Input } from "./input";
import type { Response } from "./response";
import type { Text } from "./markup";
import type { View } from "./view";
import { schedule, type ScheduleOpts, type TimedEvent } from "./timers";
import type { UsageCounter } from "./usage";

/** How the handler was reached. */
export type Surface = "text" | "slash" | "component" | "modal";

/**
 * The guild state the framework and handlers read (src/transport/guilds.ts), taking ids
 * of their kind (src/lib/snowflake.ts).
 */
export type GuildLookup = {
	readonly size: GuildState["size"];
	readonly botUserId: GuildState["botUserId"];
	botRoles(guildId: GuildId): ReturnType<GuildState["botRoles"]>;
	guildName(guildId: GuildId): ReturnType<GuildState["guildName"]>;
	memberCount(guildId: GuildId): ReturnType<GuildState["memberCount"]>;
	ownerId(guildId: GuildId): ReturnType<GuildState["ownerId"]>;
	role(guildId: GuildId, roleId: RoleId): ReturnType<GuildState["role"]>;
	roles(guildId: GuildId): ReturnType<GuildState["roles"]>;
	channel(channelId: ChannelId): ReturnType<GuildState["channel"]>;
	guildChannels(guildId: GuildId): ReturnType<GuildState["guildChannels"]>;
	overwrites(channelId: ChannelId): ReturnType<GuildState["overwrites"]>;
	guildPermissions(
		guildId: GuildId,
		userId: UserId,
		roles: readonly RoleId[],
	): ReturnType<GuildState["guildPermissions"]>;
	permissionsFor(
		guildId: GuildId,
		channelId: ChannelId,
		userId: UserId,
		roles: readonly RoleId[],
	): ReturnType<GuildState["permissionsFor"]>;
	botGuildPermissions(
		guildId: GuildId,
	): ReturnType<GuildState["botGuildPermissions"]>;
	botPermissionsFor(
		channelId: ChannelId,
	): ReturnType<GuildState["botPermissionsFor"]>;
	botOutranks(
		guildId: GuildId,
		userId: UserId,
		roles: readonly RoleId[],
	): ReturnType<GuildState["botOutranks"]>;
	systemChannel(guildId: GuildId): ReturnType<GuildState["systemChannel"]>;
	hasEmoji(guildId: GuildId, emojiId: string): boolean;
	emojiIds(guildId: GuildId): string[];
	shardOf(guildId: GuildId): ReturnType<GuildState["shardOf"]>;
};

/** A custom emoji of a guild, as Discord has it now. */
export type GuildEmoji = {
	id: string;
	name: string;
	animated: boolean;
	/** the roles that may use it; empty: everyone */
	roles: string[];
};

/**
 * A guild's settings (src/db/guild-row.ts: cached per guild). The framework reads these; a
 * feature reads and writes its own through its storage.
 */
export interface GuildSettings {
	loadPrefix(): Promise<string>;
	/** the bot manager role a server had set, which no longer counts (requires.ts says so) */
	loadManageBotRole(): Promise<RoleId | undefined>;
	loadFunEnabled(): Promise<boolean>;
	loadCommandErrors(): Promise<"always" | "admins" | "never">;
	/** whether the member turned off the `ask` question with "Don't ask again" (asking.ts) */
	loadAskSkipped(userId: UserId, ask: Ask): Promise<boolean>;
	/** the member pressed "Don't ask again" on the `ask` question: a forever setting */
	saveAskSkipped(userId: UserId, ask: Ask, now: number): Promise<void>;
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
type FetchedChannel = {
	id: ChannelId;
	/** undefined for a DM */
	guildId: GuildId | undefined;
	type: number;
	name: string | undefined;
	topic: string | undefined;
};

/** A message as Discord has it now (GET /channels/:channel/messages/:message). */
export type FetchedMessage = {
	id: MessageId;
	channelId: ChannelId;
	authorId: UserId;
	content: string;
	/**
	 * each reaction's emoji (unicode, or `name:id`) and how many reacted with it (set by
	 * the runtime; fakes may leave it out)
	 */
	reactions?: { emoji: string; count: number }[];
	/**
	 * its buttons, in rows (inside boxes too): a custom one's id, or a link's url (set by
	 * the runtime; fakes may leave it out)
	 */
	buttons?: FetchedButton[][];
	/** a components v2 message's parts, as Discord's JSON (set by the runtime) */
	layout?: unknown[];
	/** a legacy message's rows, as Discord's JSON (set by the runtime) */
	rows?: unknown[];
};

export type FetchedButton = {
	label?: string;
	/** unicode, or a custom one as `<:name:id>` */
	emoji?: string;
	/** 1 primary, 2 secondary, 3 success, 4 danger, 5 link */
	style: number;
	customId?: string;
	url?: string;
};

/** A Discord user as Discord has them now (GET /users/:user). */
export type DiscordUser = {
	id: UserId;
	username: string;
	/** the display name they chose; undefined if they have none */
	globalName: string | undefined;
	/** "0" for users with a unique username (set by the runtime; fakes may leave it out) */
	discriminator?: string;
	/** their avatar, or the default one (from their id, or a legacy discriminator), on Discord's CDN */
	avatarUrl?: string;
};

/** A guild member as Discord has them now (GET /guilds/:guild/members/:user). */
export type GuildMember = {
	user: DiscordUser;
	/** their nickname in this server */
	nick: string | undefined;
	/** when they joined the server (ms) */
	joinedAt: number;
	/** their roles' ids (not @everyone) */
	roles: RoleId[];
};

/** The Discord calls handlers may make. Every call goes through the edge's policy. */
export interface DiscordFacade {
	send(channelId: string, view: View): Promise<{ id: MessageId }>;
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
	/** Takes away the bot's own reaction (no Manage Messages needed, unlike removeReaction). */
	unreact(channelId: string, messageId: string, emoji: string): Promise<void>;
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
	/**
	 * the channel's latest messages, newest first (`limit` at most 100), or the latest
	 * before the message `before`
	 */
	messages(
		channelId: string,
		limit: number,
		before?: string,
	): Promise<{ id: MessageId; pinned: boolean }[]>;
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
	): Promise<{ id: ChannelId }>;
	/** undefined if the channel doesn't exist (any more) */
	fetchChannel(channelId: string): Promise<FetchedChannel | undefined>;
	/** `reason` goes to the server's audit log */
	editChannel(
		channelId: string,
		/** overwrites: all of the channel's, replacing the ones it has */
		edit: {
			name?: string;
			topic?: string;
			overwrites?: readonly Overwrite[];
		},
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
	/**
	 * takes away `userId`'s reaction (`emoji` as for `react`; the bot needs Manage Messages
	 * for others')
	 */
	removeReaction(
		channelId: string,
		messageId: string,
		emoji: string,
		userId: string,
	): Promise<void>;
	/** Sends a DM (opening the DM channel first). */
	dm(userId: string, view: View): Promise<{ id: MessageId }>;
	/** undefined if the user isn't a member of the guild */
	member(guildId: string, userId: string): Promise<GuildMember | undefined>;
	/** undefined if Discord has no such user */
	user(userId: string): Promise<DiscordUser | undefined>;
	/**
	 * Gives a member a role, or takes it away (`reason` goes to the server's audit log). The
	 * caller checks the role is the guild's and may be given (roles.ts canManageRole).
	 */
	addRole(
		guildId: string,
		userId: string,
		roleId: string,
		reason?: string,
	): Promise<void>;
	removeRole(
		guildId: string,
		userId: string,
		roleId: string,
		reason?: string,
	): Promise<void>;
	/** how many members have each role (roles nobody has may be missing) */
	roleMemberCounts(guildId: string): Promise<ReadonlyMap<string, number>>;
	/** Bans a member (`reason` goes to the server's audit log). */
	ban(guildId: string, userId: string, reason: string): Promise<void>;
}

/** What a collector calls with each reaction or message; an error it throws is reported. */
type CollectOptions<T> = {
	/** ends after this many ms (at most 15 minutes, the default) */
	time?: number;
	/** instead of `time`: ends once nothing has arrived for this many ms */
	idle?: number;
	on: (event: T) => void | Promise<void>;
	/** runs once when the collector has ended (by time or by hand); errors are reported */
	end?: () => void | Promise<void>;
};

/**
 * Transient collectors (events.ts) on the ctx's channel: in memory in this process, which
 * gets the guild's events, and lost on restart.
 */
export interface Collect {
	/** the reactions added to one message (people's and bots') */
	reactions(
		messageId: string,
		opts: CollectOptions<d.GatewayMessageReactionAddDispatchData>,
	): Collector;
	/** the messages sent in the channel (people's and bots') */
	messages(
		opts: CollectOptions<d.GatewayMessageCreateDispatchData>,
	): Collector;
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
	/** the command's name as it was typed: one of its aliases, if one was (lowercase) */
	readonly typedName?: string;
};

export interface Ctx {
	readonly surface: Surface;
	readonly channelId: ChannelId;
	/**
	 * Who ran the command or pressed the button; `roles` is empty outside guilds, `name`
	 * (their username) is known on interactions, `displayName` (the name the server shows:
	 * nickname, else display name, else username) on text commands and in guilds'
	 * interactions.
	 */
	readonly user: {
		readonly id: UserId;
		readonly roles: readonly RoleId[];
		readonly name?: string;
		readonly displayName?: string;
	};
	/** The guild and its settings; undefined in DMs. */
	readonly guild:
		{ readonly id: GuildId; readonly settings: GuildSettings } | undefined;
	readonly guilds: GuildLookup;
	readonly discord: DiscordFacade;
	/** Persistent elements' storage, used by `element.create`. */
	readonly elements: ElementStore;
	/** the command's message, on the text surface only */
	readonly textMessage?: TextCommandMessage;
	/** what a select press or modal submit carries; undefined on other surfaces */
	readonly input?: Input;
	/** the message whose button or select was pressed (or whose modal was submitted) */
	readonly message?: { readonly id: MessageId };
	/** the stored element whose button was pressed: its row and the stage it was at */
	readonly element?: { readonly id: number; readonly stage: number };
	/** Runs `event` later with `payload` (timers.ts); only in a guild. */
	schedule<P>(
		event: TimedEvent<P>,
		payload: P,
		opts: ScheduleOpts,
	): Promise<void>;
	/** Whether an event with this `key` is waiting to run (timers.ts). */
	isScheduled(key: string): Promise<boolean>;
	/** Cancels every event with this `key` that is waiting to run (timers.ts). */
	cancelScheduled(key: string): Promise<void>;
	/** The docs pages, for help and for answers that quote one (docsError) */
	readonly docs: DocsLookup;
	readonly collect: Collect;
	/** Counts a feature event in this guild (src/observability/command-usage.ts). */
	count(metric: EventMetric, key: string): void;
	now(): number;
	/** A number in [0, 1), like Math.random; the runtime's source, so tests can fix it. */
	random(): number;
}

/** The ctx of a command, route or element that `requires.guild`: always in a server. */
export type GuildCtx = Ctx & {
	readonly guild: NonNullable<Ctx["guild"]>;
};

/** Whether the ctx is in a server, for code that runs both in servers and outside them. */
export function inServer(ctx: Ctx): ctx is GuildCtx {
	return ctx.guild !== undefined;
}

/** The ctx a handler gets for its requirements: a GuildCtx if they include `guild`. */
export type CtxFor<R> = R extends { guild: true } ? GuildCtx : Ctx;

/** Docs pages (in docs markup, DG), for argument errors, help and docsError. */
export interface DocsLookup {
	/**
	 * a page's summaries (`title`: what lists of pages show); `hidden`: not on the website; `more`: it has a website-only rest;
	 * `panel`: the settings area it's about (registry.ts PageData)
	 */
	page(path: string):
		| {
				title: string;
				usage: string;
				description: string;
				hidden?: boolean;
				more?: boolean;
				panel?: string;
		  }
		| undefined;
	/** what help shows of a page: a topic page's short part, or a command's whole page */
	body(path: string): string | undefined;
	/** the pages that best match what's typed (src/docs/help-index.ts), for /help's suggestions */
	search(typed: string): { path: string; title: string; summary: string }[];
	/** the help page of a command by its name or any of its text names */
	commandPath(name: string): string | undefined;
	/** what a notice (command.ts notice()) answers, by its name: help on it answers the same */
	notice(
		name: string,
	): ((ctx: Ctx) => Response | Promise<Response>) | undefined;
	toDiscord(dg: string, opts: { slash: boolean; prefix: string }): string;
	/** docs markup as plain text; `command` formats a command reference */
	toPlain(dg: string, command: (textCommand: string) => string): string;
}

export interface Runtime {
	guilds: GuildLookup;
	settings(guildId: string): GuildSettings;
	discord: DiscordFacade;
	elements: ElementStore;
	docs: DocsLookup;
	/** src/observability/report-error.ts */
	reportError(
		guildId: string | undefined,
		source: string,
		error: unknown,
		context: {
			channel_id?: string;
			message_id?: string;
			user_id?: string;
			route?: string;
			error_code?: string;
		},
	): void;
	/** bot_owner: the hosters (config `owners`) */
	ownerIds: readonly string[];
	usage: UsageCounter;
	/** this process's transient collectors (collectors.ts) */
	collectors: Collectors;
	/** Queues a timed event (src/jobs/timed-events.ts); `data` is stored as JSON. */
	schedule(
		guildId: string,
		kind: string,
		data: unknown,
		opts: ScheduleOpts,
	): Promise<void>;
	/**
	 * Whether a stored event or one of this process's timers with this key is waiting
	 * (another process's timers aren't seen).
	 */
	isScheduled(key: string): Promise<boolean>;
	/** Cancels the stored events and this process's timers with this key. */
	cancelScheduled(key: string): Promise<void>;
	now(): number;
	/** ctx.random's source; Math.random when not given */
	random?(): number;
}

export function createCtx(
	runtime: Runtime,
	at: {
		surface: Surface;
		guildId: string | undefined;
		channelId: string;
		userId: string;
		roles: readonly string[];
		textMessage?: TextCommandMessage;
		input?: Input;
		messageId?: string;
		userName?: string;
		displayName?: string;
	},
): Ctx {
	// the ids come from Discord's payloads here: where they enter, they're branded
	return {
		surface: at.surface,
		channelId: at.channelId as ChannelId,
		user: {
			id: at.userId as UserId,
			roles: at.roles as readonly RoleId[],
			name: at.userName,
			displayName: at.displayName,
		},
		guild:
			at.guildId === undefined
				? undefined
				: {
						id: at.guildId as GuildId,
						settings: runtime.settings(at.guildId),
					},
		guilds: runtime.guilds,
		discord: runtime.discord,
		elements: runtime.elements,
		textMessage: at.textMessage,
		...(at.input && { input: at.input }),
		...(at.messageId !== undefined && {
			message: { id: at.messageId as MessageId },
		}),
		schedule: (event, payload, opts) =>
			schedule(runtime, at.guildId, event, payload, opts),
		isScheduled: (key) => runtime.isScheduled(key),
		cancelScheduled: (key) => runtime.cancelScheduled(key),
		docs: runtime.docs,
		collect: collectFor(runtime, at.guildId, at.channelId),
		count: (metric, key) => runtime.usage.event(metric, key, at.guildId),
		now: () => runtime.now(),
		random: () => (runtime.random ? runtime.random() : Math.random()),
	};
}

/** ctx.collect over the runtime's collectors; callback errors go to reportError. */
export function collectFor(
	runtime: Pick<Runtime, "collectors" | "reportError">,
	guildId: string | undefined,
	channelId: string,
): Collect {
	const safely =
		<T>(on: (event: T) => void | Promise<void>) =>
		(event: T): void => {
			const report = (e: unknown) =>
				runtime.reportError(guildId, "collect", e, {
					channel_id: channelId,
				});
			try {
				const result = on(event);
				if (result) result.catch(report);
			} catch (e) {
				report(e);
			}
		};
	const withEnd = (c: Collector, end?: () => void | Promise<void>) => {
		if (end) void c.done.then(() => safely(end)(undefined));
		return c;
	};
	return {
		reactions: (messageId, o) =>
			withEnd(
				runtime.collectors.collect({
					guildId,
					channelId,
					messageId,
					time: o.time,
					idle: o.idle,
					onReaction: safely(o.on),
				}),
				o.end,
			),
		messages: (o) =>
			withEnd(
				runtime.collectors.collect({
					guildId,
					channelId,
					time: o.time,
					idle: o.idle,
					onMessage: safely(o.on),
				}),
				o.end,
			),
	};
}
