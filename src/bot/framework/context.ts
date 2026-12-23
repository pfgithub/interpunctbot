// The ctx a handler gets, and the runtime it is built from.
//
// Handlers read Discord state and settings and cause effects only through the ctx, so they
// don't import the client, the database or each other's globals, and unit tests can hand
// them a fake (tests/unit/helpers/test-ctx.ts). The runtime is what the framework itself needs on top: the
// real one is wired in runtime.ts.

import type {
	ButtonStyle,
	ChannelType,
	RESTPostAPIGuildChannelJSONBody,
} from "discord-api-types/v10";
import type { MessagePayload, ReactionPayload } from "./payloads";
import type {
	ChannelId,
	GuildId,
	MessageId,
	RoleId,
	UserId,
} from "../../lib/snowflake";
import type { Ask } from "./skipped-asks";
import type { Audience } from "./guild-settings";
import type { GuildState, Overwrite } from "../../transport/guilds";
import type { EventMetric } from "../../observability/command-usage";
import type { ErrorContext } from "../../observability/report-error";
import type { ElementStore } from "./elements/store";
import type { Collector, CollectorEnd, Collectors } from "./events";
import type { Input } from "./input";
import type { Response } from "./response";
import type { Text } from "./markup";
import type { TextNode } from "./text-tree";
import type { Catalog, Plain, PlainLike } from "./i18n";
import type { Feature } from "./feature";
import { settingsAreasOf, type SettingsArea } from "./settings-area";
import type { View } from "./view";
import type { IfMarked } from "./sensitive";
import {
	ctxWithoutGuild,
	type ScheduleOpts,
	type Scheduled,
	type TimedEvent,
} from "./timers";
import type { UsageCounter } from "./usage";
import { guardChannel, guardCollect } from "./channel-access";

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
	emojis(guildId: GuildId): ReturnType<GuildState["emojis"]>;
	emoji(guildId: GuildId, emojiId: string): ReturnType<GuildState["emoji"]>;
	shardOf(guildId: GuildId): ReturnType<GuildState["shardOf"]>;
};

/** A custom emoji of a guild, as Discord has it now. */
export type GuildEmoji = {
	id: string;
	name: string;
	animated: boolean;
	/** the roles that may use it; empty: everyone */
	roles: RoleId[];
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
	loadCommandErrors(): Promise<Audience>;
	/** who is told "I don't know the command" */
	loadUnknownCommands(): Promise<Audience>;
	/** whether the member turned off the `ask` question with "Don't ask again" (asking.ts) */
	loadAskSkipped(userId: UserId, ask: Ask): Promise<boolean>;
	/** the member pressed "Don't ask again" on the `ask` question: a forever setting */
	saveAskSkipped(userId: UserId, ask: Ask, now: number): Promise<void>;
}

/** A channel to create (POST /guilds/:guild/channels). */
export type NewChannel = {
	/** a catalog text, or a name of the bot's own (like ticket-<id>) */
	name: Plain | string;
	type: NonNullable<RESTPostAPIGuildChannelJSONBody["type"]>;
	parentId?: ChannelId;
	topic?: Plain | string;
	overwrites?: readonly Overwrite[];
};

/** A channel as Discord has it now (GET /channels/:channel). */
type FetchedChannel = {
	id: ChannelId;
	/** undefined for a DM */
	guildId: GuildId | undefined;
	type: ChannelType;
	name: string | undefined;
	topic: string | undefined;
	/** the category it's in */
	categoryId: ChannelId | undefined;
	/** its slowmode in seconds (0: off) */
	slowmode: number;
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
	style: ButtonStyle;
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
	/**
	 * Sends a message. `ifMarked`: when Discord marks one of its uploaded files as
	 * sensitive, the message becomes this (the marked files taken off) in place of being
	 * deleted (sensitive.ts).
	 */
	send(
		channelId: ChannelId,
		view: View,
		opts?: { ifMarked?: IfMarked },
	): Promise<{ id: MessageId }>;
	/**
	 * Edits a message the bot sent. A layout replaces a legacy message (its content and
	 * embeds are cleared); a legacy message can't replace a layout (Discord refuses it).
	 */
	edit(channelId: ChannelId, messageId: MessageId, view: View): Promise<void>;
	/** Edits only a message's text: its embeds, attachments and components stay. */
	editText(
		channelId: ChannelId,
		messageId: MessageId,
		text: Text,
	): Promise<void>;
	/**
	 * A server's name, asked of Discord: for a server another bot process holds, whose name
	 * this one doesn't keep (GuildState.guildName)
	 */
	fetchGuildName(guildId: GuildId): Promise<string>;
	/** undefined if it doesn't exist (any more) or the bot can't read it */
	fetchMessage(
		channelId: ChannelId,
		messageId: MessageId,
	): Promise<FetchedMessage | undefined>;
	/** `emoji`: a unicode emoji or a custom one as `name:id` */
	react(
		channelId: ChannelId,
		messageId: MessageId,
		emoji: string,
	): Promise<void>;
	/** Takes away the bot's own reaction (no Manage Messages needed, unlike removeReaction). */
	unreact(
		channelId: ChannelId,
		messageId: MessageId,
		emoji: string,
	): Promise<void>;
	/**
	 * Edits an interaction's message through its token (`@original`: its reply, or the
	 * message its component was on once the answer updated it), ephemeral ones included.
	 * Discord takes the token for 15 minutes after the interaction (INTERACTION_TOKEN_MS).
	 */
	editInteractionReply(
		interaction: { app: string; token: string },
		view: View,
	): Promise<void>;
	/** "inter·punct is typing…" in the channel, for about ten seconds */
	typing(channelId: ChannelId): Promise<void>;
	emoji(guildId: GuildId, emojiId: string): Promise<GuildEmoji>;
	/** `reason` shows in the server's audit log */
	setEmojiRoles(
		guildId: GuildId,
		emojiId: string,
		roles: readonly RoleId[],
		reason: PlainLike,
	): Promise<GuildEmoji>;
	/**
	 * the channel's latest messages, newest first (`limit` at most 100), or the latest
	 * before the message `before`
	 */
	messages(
		channelId: ChannelId,
		limit: number,
		before?: MessageId,
	): Promise<ListedMessage[]>;
	/**
	 * Several in one bulk delete (Discord refuses messages older than two weeks there),
	 * one on its own, none without a call.
	 */
	deleteMessages(
		channelId: ChannelId,
		messageIds: readonly MessageId[],
	): Promise<void>;
	/** `reason` goes to the server's audit log */
	setSlowmode(
		channelId: ChannelId,
		seconds: number,
		reason: PlainLike,
	): Promise<void>;
	createChannel(
		guildId: GuildId,
		channel: NewChannel,
	): Promise<{ id: ChannelId }>;
	/** a post in the forum channel `forumId`: `name` its title, `starter` its first message */
	createForumPost(
		forumId: ChannelId,
		name: Plain | string,
		starter: View,
	): Promise<{ id: ChannelId }>;
	/** undefined if the channel doesn't exist (any more) */
	fetchChannel(channelId: ChannelId): Promise<FetchedChannel | undefined>;
	/** `reason` goes to the server's audit log */
	editChannel(
		channelId: ChannelId,
		/** overwrites: all of the channel's, replacing the ones it has */
		edit: {
			name?: Plain | string;
			topic?: Plain | string;
			overwrites?: readonly Overwrite[];
		},
		reason?: PlainLike,
	): Promise<void>;
	deleteChannel(channelId: ChannelId, reason?: PlainLike): Promise<void>;
	/** the first `limit` (at most 100) users who reacted with `emoji` */
	reactionUsers(
		channelId: ChannelId,
		messageId: MessageId,
		emoji: string,
		limit: number,
	): Promise<UserId[]>;
	/**
	 * takes away `userId`'s reaction (`emoji` as for `react`; the bot needs Manage Messages
	 * for others')
	 */
	removeReaction(
		channelId: ChannelId,
		messageId: MessageId,
		emoji: string,
		userId: UserId,
	): Promise<void>;
	/** Sends a DM (opening the DM channel first). */
	dm(userId: UserId, view: View): Promise<{ id: MessageId }>;
	/** undefined if the user isn't a member of the guild */
	member(guildId: GuildId, userId: UserId): Promise<GuildMember | undefined>;
	/** undefined if Discord has no such user */
	user(userId: UserId): Promise<DiscordUser | undefined>;
	/**
	 * Gives a member a role, or takes it away (`reason` goes to the server's audit log). The
	 * caller checks the role is the guild's and may be given (roles.ts canManageRole).
	 */
	addRole(
		guildId: GuildId,
		userId: UserId,
		roleId: RoleId,
		reason?: PlainLike,
	): Promise<void>;
	removeRole(
		guildId: GuildId,
		userId: UserId,
		roleId: RoleId,
		reason?: PlainLike,
	): Promise<void>;
	/** how many members have each role (roles nobody has may be missing) */
	roleMemberCounts(guildId: GuildId): Promise<ReadonlyMap<RoleId, number>>;
	/** Bans a member (`reason` goes to the server's audit log). */
	ban(guildId: GuildId, userId: UserId, reason: PlainLike): Promise<void>;
	/** Lifts a user's ban (`reason` goes to the server's audit log). */
	unban(guildId: GuildId, userId: UserId, reason: PlainLike): Promise<void>;
}

/** What a collector calls with each reaction or message; an error it throws is reported. */
type CollectOptions<T> = {
	/** when it ends (events.ts CollectorEnd); by default after 15 minutes, the most */
	ends?: CollectorEnd;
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
		messageId: MessageId,
		opts: CollectOptions<ReactionPayload>,
	): Collector;
	/** the messages sent in the channel (people's and bots') */
	messages(opts: CollectOptions<MessagePayload>): Collector;
}

/** A message as a channel's list of messages gives it. */
export type ListedMessage = {
	readonly id: MessageId;
	readonly pinned: boolean;
	readonly authorId: UserId;
	/** sent by a bot or a webhook */
	readonly bot: boolean;
	readonly content: string;
};

/** A file attached to a message. */
export type Attachment = {
	readonly url: string;
	readonly filename: string;
	readonly contentType: string | undefined;
	/** its alt text, as the uploader wrote it */
	readonly description?: string;
};

/** A text command's own message, for what a command reads beyond its arguments. */
export type TextCommandMessage = {
	readonly id: MessageId;
	/** the whole message, prefix and command name included */
	readonly content: string;
	readonly attachments: readonly Attachment[];
	/** the command's name as it was typed: one of its aliases, if one was (lowercase) */
	readonly typedName?: string;
	/** the message it's a reply to, if it is one */
	readonly replyingTo?: MessageId;
};

/** How long Discord takes an interaction's token: its message can be edited until then. */
export const INTERACTION_TOKEN_MS = 15 * 60 * 1000;

export interface Ctx {
	readonly surface: Surface;
	/**
	 * The text of the locale of whoever ran the command or pressed the button (Discord's
	 * locale for them; the server's on text commands): for what answers them.
	 */
	readonly t: Catalog;
	/**
	 * The text of the server's locale (English outside servers): for what is posted for
	 * everyone rather than as an answer, like a welcome, a log entry or a ticket's message.
	 */
	readonly guildT: Catalog;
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
	/**
	 * the message whose button or select was pressed (or whose modal was submitted), with
	 * its buttons as Discord sent them with the press
	 */
	readonly message?: {
		readonly id: MessageId;
		readonly buttons: readonly FetchedButton[][];
	};
	/**
	 * On an interaction: edits its message later (DiscordFacade.editInteractionReply), for
	 * up to INTERACTION_TOKEN_MS after it, e.g. a board only its player sees
	 */
	readonly editLater?: (view: View) => Promise<void>;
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
	/**
	 * The events of `event`'s kind waiting to run whose key starts with `keyPrefix`, soonest
	 * first (timers.ts); in the ctx's guild, or `opts.guildId`'s.
	 */
	findScheduled<P>(
		event: TimedEvent<P>,
		keyPrefix: string,
		opts?: { guildId?: GuildId },
	): Promise<Scheduled<P>[]>;
	/** The docs pages, for help and for answers that quote one (docsError) */
	readonly docs: DocsLookup;
	/** What the features offer each other through their hooks (feature.ts Feature). */
	readonly features: FeatureHooks;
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

/**
 * Docs pages, for argument errors, help and docsError. Their text is docs text: Discord
 * markdown with helper calls (src/bot/framework/docs/helpers.ts), shown with toDiscord.
 */
export interface DocsLookup {
	/**
	 * a page's summaries (`title`: what lists of pages show); `hidden`: not on the website; `more`: it has a website-only rest;
	 * `panel`: the settings area it's about (src/bot/framework/docs/registry.ts RegisteredPage)
	 */
	page(path: string):
		| {
				title: TextNode;
				/** a command page's usage line; other pages have none */
				usage?: TextNode;
				description: TextNode;
				hidden?: boolean;
				more?: boolean;
				panel?: string;
				/** an error page's overview, without its "More info" link */
				overview?: TextNode;
		  }
		| undefined;
	/** what help shows of a page: a topic page's short part, or a command's whole page */
	body(path: string): TextNode | undefined;
	/** the pages that best match what's typed (src/bot/framework/docs/help-index.ts), for /help's suggestions */
	search(typed: string): {
		path: string;
		title: string;
		summary: string;
		/** the title and summary as texts that keep their trees */
		shown: { title: Plain; summary: Plain };
	}[];
	/** the help page of a command by its name or any of its text names */
	commandPath(name: string): string | undefined;
	/**
	 * the text name (an alias too) of a command on a help page that isn't hidden closest to
	 * `typed`, if one is close enough to be what was meant (src/lib/closest.ts)
	 */
	closestCommand(typed: string): string | undefined;
	/** what a notice (command.ts notice()) answers, by its name: help on it answers the same */
	notice(
		name: string,
	): ((ctx: Ctx) => Response | Promise<Response>) | undefined;
	/** docs text as help in Discord shows it, in the syntax of the form it was asked in */
	toDiscord(
		text: TextNode,
		opts: { slash: boolean; prefix: string },
	): TextNode;
	/** docs text as plain text on one line; `command` formats a command reference */
	toPlain(text: TextNode, command: (textCommand: string) => string): string;
}

/** The features' hooks, asked by another feature (feature.ts Feature: diagnose, messageEditor). */
type FeatureHooks = {
	/**
	 * each feature's part of /diagnose for this server, in feature-list order, with the id
	 * of its settings area if it has one; none outside a server
	 */
	diagnostics(): Promise<{ text: Text; area?: string }[]>;
	/** the first feature's own editor for `message` (welcome: a posted welcome), if one has it */
	editorFor(message: FetchedMessage): Promise<Response | undefined>;
	/** the features' settings areas, in /settings' order (settings-area.ts) */
	readonly settingsAreas: readonly SettingsArea[];
	/** the settings area with this id, if there is one */
	settingsArea(id: string): SettingsArea | undefined;
};

export interface Runtime {
	/** the catalog of a Discord locale ("en-US"), or the default one (src/bot/catalogs.ts) */
	catalog(locale: string | undefined): Catalog;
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
		context: ErrorContext,
	): void;
	/** bot_owner: the hosters (config `owners`) */
	ownerIds: readonly string[];
	usage: UsageCounter;
	/** this process's transient collectors (events.ts Collectors) */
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
	/**
	 * The feature events of a guild waiting to run whose key starts with `keyPrefix`,
	 * soonest first: rows, and this process's timers (other processes' aren't seen).
	 */
	findScheduled(
		guildId: string,
		keyPrefix: string,
	): Promise<{ key: string; due: number; kind: string; data: unknown }[]>;
	now(): number;
	/** ctx.random's source, for the server it's in (undefined: a DM); Math.random when not given */
	random?(guildId: string | undefined): number;
	/** the features, for their hooks (ctx.features) */
	features: readonly Feature[];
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
		/** the buttons of the message `messageId` */
		messageButtons?: FetchedButton[][];
		userName?: string;
		displayName?: string;
		/** the user's Discord locale (interactions); a text command uses the server's */
		locale?: string;
		/** the server's Discord locale */
		guildLocale?: string;
		/** the interaction's app and token, to edit its message later (ctx.editLater) */
		interaction?: { app: string; token: string };
	},
): Ctx {
	// the ids come from Discord's payloads here: where they enter, they're branded
	const ctx: Ctx = {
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
		...ctxWithoutGuild(runtime, at.guildId, at.guildLocale),
		t: runtime.catalog(at.locale ?? at.guildLocale),
		elements: runtime.elements,
		textMessage: at.textMessage,
		...(at.input && { input: at.input }),
		...(at.messageId !== undefined && {
			message: {
				id: at.messageId as MessageId,
				buttons: at.messageButtons ?? [],
			},
		}),
		...(at.interaction && {
			editLater: (view: View) =>
				runtime.discord.editInteractionReply(at.interaction!, view),
		}),
		docs: runtime.docs,
		// what the bot does in the ctx's channel itself needs it to see the channel; the
		// answer doesn't (channel-access.ts)
		discord: guardChannel(
			runtime.discord,
			runtime.guilds,
			at.channelId as ChannelId,
			() => ctx.t,
		),
		collect: guardCollect(
			collectFor(
				runtime,
				at.guildId as GuildId | undefined,
				at.channelId as ChannelId,
			),
			runtime.guilds,
			at.channelId as ChannelId,
			() => ctx.t,
		),
		random: () =>
			runtime.random ? runtime.random(at.guildId) : Math.random(),
		features: featureHooks(runtime.features, () => ctx),
	};
	return ctx;
}

/** each feature list's settings areas, sorted once */
const areaLists = new WeakMap<readonly Feature[], readonly SettingsArea[]>();
function areasOf(features: readonly Feature[]): readonly SettingsArea[] {
	let areas = areaLists.get(features);
	if (!areas) areaLists.set(features, (areas = settingsAreasOf(features)));
	return areas;
}

/** ctx.features over the features' hooks; `ctx` is the ctx they're asked with. */
function featureHooks(
	features: readonly Feature[],
	ctx: () => Ctx,
): FeatureHooks {
	return {
		get settingsAreas() {
			return areasOf(features);
		},
		settingsArea: (id) => areasOf(features).find((a) => a.id === id),
		async diagnostics() {
			const c = ctx();
			if (!c.guild) return [];
			const guildCtx = c as GuildCtx;
			const parts: { text: Text; area?: string }[] = [];
			for (const f of features) {
				const part = await f.diagnose?.(guildCtx);
				const area = f.settingsArea?.id;
				if (part) parts.push({ text: part, ...(area ? { area } : {}) });
			}
			return parts;
		},
		async editorFor(message) {
			for (const f of features) {
				const editor = await f.messageEditor?.(ctx(), message);
				if (editor) return editor;
			}
			return undefined;
		},
	};
}

/** ctx.collect over the runtime's collectors; callback errors go to reportError. */
export function collectFor(
	runtime: Pick<Runtime, "collectors" | "reportError">,
	guildId: GuildId | undefined,
	channelId: ChannelId,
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
					ends: o.ends,
					onReaction: safely(o.on),
				}),
				o.end,
			),
		messages: (o) =>
			withEnd(
				runtime.collectors.collect({
					guildId,
					channelId,
					ends: o.ends,
					onMessage: safely(o.on),
				}),
				o.end,
			),
	};
}
