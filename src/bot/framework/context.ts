// The ctx a handler gets, and the runtime it is built from.
//
// Handlers read Discord state and settings and cause effects only through the ctx, so they
// don't import the client, the database or each other's globals, and unit tests can hand
// them a fake (testing.ts). The runtime is what the framework itself needs on top: the
// real one is wired in runtime.ts.

import type * as d from "discord-api-types/v10";
import type { GuildState, Overwrite } from "../../transport/guilds";
import type { ElementStore } from "./elements";
import type { Collector, Collectors } from "./events";
import type { Input } from "./input";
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
	| "role"
	| "roles"
	| "channel"
	| "guildChannels"
	| "overwrites"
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
	type: number;
	name: string | undefined;
	topic: string | undefined;
};

/** The Discord calls handlers may make. Every call goes through the edge's policy. */
export interface DiscordFacade {
	send(channelId: string, view: View): Promise<{ id: string }>;
	/**
	 * Edits a message the bot sent. A layout replaces a legacy message (its content and
	 * embeds are cleared); a legacy message can't replace a layout (Discord refuses it).
	 */
	edit(channelId: string, messageId: string, view: View): Promise<void>;
	/** `emoji`: a unicode emoji or a custom one as `name:id` */
	react(channelId: string, messageId: string, emoji: string): Promise<void>;
	/** takes away someone's reaction (`emoji` as for `react`) */
	removeReaction(
		channelId: string,
		messageId: string,
		emoji: string,
		userId: string,
	): Promise<void>;
	/** "inter·punct is typing…" in the channel, for about ten seconds */
	typing(channelId: string): Promise<void>;
	createChannel(
		guildId: string,
		channel: NewChannel,
	): Promise<{ id: string }>;
	/** undefined if the channel doesn't exist (any more) */
	fetchChannel(channelId: string): Promise<FetchedChannel | undefined>;
}

/** What a collector calls with each reaction or message; an error it throws is reported. */
export type CollectOpts<T> = {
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
		opts: CollectOpts<d.GatewayMessageReactionAddDispatchData>,
	): Collector;
	/** the messages sent in the channel (people's and bots') */
	messages(opts: CollectOpts<d.GatewayMessageCreateDispatchData>): Collector;
}

export interface Ctx {
	readonly surface: Surface;
	readonly channelId: string;
	/**
	 * Who ran the command or pressed the button; `roles` is empty outside guilds, `name`
	 * (their username) is known on interactions.
	 */
	readonly user: {
		readonly id: string;
		readonly roles: readonly string[];
		readonly name?: string;
	};
	/** The guild and its settings; undefined in DMs. */
	readonly guild:
		{ readonly id: string; readonly settings: GuildSettings } | undefined;
	readonly guilds: GuildLookup;
	readonly discord: DiscordFacade;
	/** Persistent elements' storage, used by `element.create`. */
	readonly elements: ElementStore;
	/** what a select press or modal submit carries; undefined on other surfaces */
	readonly input?: Input;
	/** Runs `event` later with `payload` (timers.ts); only in a guild. */
	schedule<P>(
		event: TimedEvent<P>,
		payload: P,
		opts: ScheduleOpts,
	): Promise<void>;
	/** Docs pages, for answers that quote one (docsError) */
	readonly docs: DocsLookup;
	readonly collect: Collect;
	now(): number;
}

/** Docs pages (DG markup until Phase 5), for argument errors and docsError. */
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
	/** this process's transient collectors (src/collectors.ts) */
	collectors: Collectors;
	/** Queues a timed event (src/fancy/lib/TimedEventsAt2.ts); `data` is stored as JSON. */
	schedule(
		guildId: string,
		kind: string,
		data: unknown,
		opts: ScheduleOpts,
	): Promise<void>;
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
		userName?: string;
	},
): Ctx {
	return {
		surface: at.surface,
		channelId: at.channelId,
		user: { id: at.userId, roles: at.roles, name: at.userName },
		guild:
			at.guildId === undefined
				? undefined
				: { id: at.guildId, settings: runtime.settings(at.guildId) },
		guilds: runtime.guilds,
		discord: runtime.discord,
		elements: runtime.elements,
		...(at.input && { input: at.input }),
		schedule: (event, payload, opts) =>
			schedule(runtime, at.guildId, event, payload, opts),
		docs: runtime.docs,
		collect: collectFor(runtime, at.guildId, at.channelId),
		now: () => runtime.now(),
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
				runtime.reportError(guildId ?? "0", "collect", e, {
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
