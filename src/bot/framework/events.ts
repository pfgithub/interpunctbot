// Gateway events for features: per-message hooks, reaction hooks, member hooks and
// transient collectors. src/bot/dispatcher.ts feeds them from @discordjs/core's MESSAGE_CREATE
// MESSAGE_REACTION_ADD and MESSAGE_REACTION_REMOVE, src/bot/app.ts from GUILD_MEMBER_ADD and GUILD_MEMBER_REMOVE, with
// the raw payloads.
//
// - Message hooks run for every message, before it is read as a command, one after another
//   in feature-list order. Every hook runs; a message the bot ignores (from a bot) reaches
//   only the hooks that ask for those. In a guild they get a BackgroundCtx for it. A
//   `background` hook (autodelete) runs beside them and the command instead, so a slow
//   or failing one never holds up commands; its errors are reported on their own.
// - Member hooks run when someone joins or leaves a guild (or is kicked or banned), every
//   one in feature-list order, with a BackgroundCtx for the guild.
// - Reaction hooks run for reactions people add in guilds, in feature-list order, until
//   one returns true (handled). Reaction-remove hooks run for reactions people take off
//   in guilds, every one in feature-list order.
// - Collectors watch one message's reactions or one channel's messages for a while (trivia,
//   randomword, quickrank's confirmation). They live in memory in the process that
//   started them and end after at most 15 minutes, or, with `idle`, once nothing has
//   arrived for that long; a restart loses them. The edge shards
//   by guild, so a guild's events reach the process that holds its collectors.

import type { GuildId } from "../../lib/snowflake";
import type * as d from "discord-api-types/v10";
import {
	branded,
	type MemberAddPayload,
	type MemberRemovePayload,
	type MessagePayload,
	type ReactionPayload,
	type ReactionRemovePayload,
} from "./payloads";
import type { Ctx, DiscordFacade } from "./context";
import type { Feature } from "./feature";
import type { Catalog } from "./i18n";
import type { BackgroundCtx } from "./timers";
import type { GuildState } from "../../transport/guilds";
import { env } from "../../env";
import { MINUTE } from "../../lib/time-units";

type MessageHook = {
	/** `ctx`: the message's guild; undefined in DMs */
	run(msg: MessagePayload, ctx: BackgroundCtx | undefined): Promise<void>;
	/** also run for messages the bot ignores as commands (from bots and webhooks) */
	ignored?: boolean;
	/**
	 * run beside the other hooks and the command, not before them; what it throws is
	 * reported (runBackgroundMessageHooks)
	 */
	background?: boolean;
};

/**
 * What a reaction hook gets: the reaction's guild, its channel, and collectors there (for a
 * hook that waits for more reactions on the message, as quickrank's ✅).
 */
export type ReactionCtx = BackgroundCtx & Pick<Ctx, "channelId" | "collect">;

/** Reactions in guilds only: the ctx always has the guild. */
type ReactionHook = (
	reaction: ReactionPayload,
	ctx: ReactionCtx,
) => Promise<boolean>;

/** A reaction taken off, in a guild; the ctx is a reaction hook's. */
type ReactionRemoveHook = (
	reaction: ReactionRemovePayload,
	ctx: ReactionCtx,
) => Promise<void>;

type MemberAddHook = (
	member: MemberAddPayload,
	ctx: BackgroundCtx,
) => Promise<void>;

/** `data.user`: the user, not the member (they're gone) */
type MemberRemoveHook = (
	data: MemberRemovePayload,
	ctx: BackgroundCtx,
) => Promise<void>;

/**
 * The gateway became ready (at startup and after each reconnect), in any bot process: for
 * work that waits for Discord, such as ip!restart's report. Not in a server.
 */
type ReadyHook = (ctx: ReadyCtx) => Promise<void>;
/** The bot was added to a server (not a server it had at startup, or after an outage). */
type GuildJoinedHook = (ctx: BackgroundCtx) => Promise<void>;
/** `t`: the default locale's catalog (the hook is for no one in particular) */
type ReadyCtx = { discord: DiscordFacade; now(): number; t: Catalog };

export type FeatureEvents = {
	message?: MessageHook;
	reactionAdd?: ReactionHook;
	reactionRemove?: ReactionRemoveHook;
	memberAdd?: MemberAddHook;
	memberRemove?: MemberRemoveHook;
	ready?: ReadyHook;
	guildJoined?: GuildJoinedHook;
};

/**
 * Runs every feature's ready hook, all at once; resolves when they're done. What one
 * throws goes to `report`, and the others go on.
 */
export async function runReadyHooks(
	features: readonly Feature[],
	ctx: ReadyCtx,
	report: (feature: string, e: unknown) => void,
): Promise<void> {
	await Promise.all(
		features.map(async (f) => {
			try {
				await f.events?.ready?.(ctx);
			} catch (e) {
				report(f.name, e);
			}
		}),
	);
}

/** Whether a message hook runs for a message; an ignored one only reaches hooks that ask for it. */
function wantsMessage(hook: { ignored?: boolean }, ignored: boolean): boolean {
	return hook.ignored === true || !ignored;
}

/**
 * Runs every feature's message hook but the background ones, in order. An error stops the
 * rest.
 */
export async function runMessageHooks(
	features: readonly Feature[],
	msg: MessagePayload,
	ignored: boolean,
	ctxFor?: (guildId: GuildId) => BackgroundCtx,
): Promise<void> {
	const ctx = msg.guild_id && ctxFor ? ctxFor(msg.guild_id) : undefined;
	for (const f of features) {
		const hook = f.events?.message;
		if (hook && !hook.background && wantsMessage(hook, ignored))
			await hook.run(msg, ctx);
	}
}

/**
 * Runs the background message hooks, all at once; resolves when they're done. What one
 * throws goes to `report`, and the others go on.
 */
export async function runBackgroundMessageHooks(
	features: readonly Feature[],
	msg: MessagePayload,
	ignored: boolean,
	ctxFor: (guildId: GuildId) => BackgroundCtx,
	report: (e: unknown) => void,
): Promise<void> {
	const ctx = msg.guild_id ? ctxFor(msg.guild_id) : undefined;
	await Promise.all(
		features.flatMap((f) => {
			const hook = f.events?.message;
			if (!hook?.background || !wantsMessage(hook, ignored)) return [];
			return [hook.run(msg, ctx).catch(report)];
		}),
	);
}

/** Runs every feature's member-join hook, in order. An error stops the rest. */
export async function runMemberAddHooks(
	features: readonly Feature[],
	member: MemberAddPayload,
	ctx: BackgroundCtx,
): Promise<void> {
	for (const f of features) await f.events?.memberAdd?.(member, ctx);
}

/**
 * Runs every feature's bot-added hook, all at once; resolves when they're done. What one
 * throws goes to `report`, and the others go on.
 */
export async function runGuildJoinedHooks(
	features: readonly Feature[],
	ctx: BackgroundCtx,
	report: (feature: string, e: unknown) => void,
): Promise<void> {
	await Promise.all(
		features.map(async (f) => {
			try {
				await f.events?.guildJoined?.(ctx);
			} catch (e) {
				report(f.name, e);
			}
		}),
	);
}

/** Runs every feature's member-leave hook, in order. An error stops the rest. */
export async function runMemberRemoveHooks(
	features: readonly Feature[],
	data: MemberRemovePayload,
	ctx: BackgroundCtx,
): Promise<void> {
	for (const f of features) await f.events?.memberRemove?.(data, ctx);
}

/** Runs the features' reaction hooks in order until one handles the reaction. */
export async function runReactionHooks(
	features: readonly Feature[],
	reaction: ReactionPayload,
	ctx: ReactionCtx,
): Promise<boolean> {
	for (const f of features) {
		const hook = f.events?.reactionAdd;
		if (hook && (await hook(reaction, ctx))) return true;
	}
	return false;
}

/** Runs every feature's reaction-remove hook, in order. An error stops the rest. */
export async function runReactionRemoveHooks(
	features: readonly Feature[],
	reaction: ReactionRemovePayload,
	ctx: ReactionCtx,
): Promise<void> {
	for (const f of features) await f.events?.reactionRemove?.(reaction, ctx);
}

export const MAX_COLLECTOR_MS = 15 * MINUTE;

export type CollectorSpec = {
	/** undefined in DMs */
	guildId: GuildId | undefined;
	channelId: string;
	/** collect the reactions added to this message */
	messageId?: string;
	onReaction?(reaction: ReactionPayload): void;
	/** collect the channel's messages */
	onMessage?(msg: MessagePayload): void;
	/** when it ends; by default after MAX_COLLECTOR_MS */
	ends?: CollectorEnd;
};

/**
 * When a collector ends: `afterMs` after it starts (at most MAX_COLLECTOR_MS), or once
 * nothing has arrived for `idleMs`, however long it has run.
 */
export type CollectorEnd = { afterMs: number } | { idleMs: number };

export type Collector = {
	end(): void;
	/**
	 * Ends it `ms` from now instead of when `ends` would: for a window that starts
	 * later than the collector, e.g. once a message's reactions have been added.
	 */
	endIn(ms: number): void;
	/** resolves when the collector ends */
	readonly done: Promise<void>;
};

type Entry = CollectorSpec & { stop: () => void; seen: () => void };

/** Every running collector of this process, by the message and channel it watches. */
export class Collectors {
	private readonly byMessage = new Map<string, Set<Entry>>();
	private readonly byChannel = new Map<string, Set<Entry>>();

	/**
	 * `ownsGuild` (tests only) asserts that a guild's collector starts in the process that
	 * gets the guild's events.
	 */
	constructor(
		private readonly opts: {
			ownsGuild?: (guildId: GuildId) => boolean;
		} = {},
	) {}

	collect(o: CollectorSpec): Collector {
		if (o.guildId && this.opts.ownsGuild && !this.opts.ownsGuild(o.guildId))
			throw new Error(
				`assertion failed: a collector for guild ${o.guildId} in a process that doesn't get its events`,
			);
		let resolve!: () => void;
		const done = new Promise<void>((r) => (resolve = r));
		const keys: [Map<string, Set<Entry>>, string][] = [];
		if (o.messageId && o.onReaction)
			keys.push([this.byMessage, o.messageId]);
		if (o.onMessage) keys.push([this.byChannel, o.channelId]);
		const ends = o.ends ?? { afterMs: MAX_COLLECTOR_MS };
		const idle = "idleMs" in ends;
		const lifetime = idle
			? ends.idleMs
			: Math.min(ends.afterMs, MAX_COLLECTOR_MS);
		let timer: ReturnType<typeof setTimeout> | undefined;
		/** endIn set the end: arrivals no longer push it back */
		let fixed = false;
		const entry: Entry = {
			...o,
			seen: () => {
				if (!idle || fixed) return;
				clearTimeout(timer);
				timer = setTimeout(entry.stop, lifetime);
			},
			stop: () => {
				clearTimeout(timer);
				for (const [map, key] of keys) {
					const set = map.get(key);
					set?.delete(entry);
					if (set?.size === 0) map.delete(key);
				}
				resolve();
			},
		};
		for (const [map, key] of keys) {
			let set = map.get(key);
			if (!set) map.set(key, (set = new Set()));
			set.add(entry);
		}
		timer = setTimeout(entry.stop, lifetime);
		return {
			end: entry.stop,
			endIn: (ms) => {
				fixed = true;
				clearTimeout(timer);
				timer = setTimeout(entry.stop, Math.min(ms, MAX_COLLECTOR_MS));
			},
			done,
		};
	}

	reactionAdded(raw: d.GatewayMessageReactionAddDispatchData): void {
		const reaction = branded.reaction(raw);
		for (const e of [...(this.byMessage.get(reaction.message_id) ?? [])]) {
			e.seen();
			e.onReaction?.(reaction);
		}
	}

	messageCreated(raw: d.GatewayMessageCreateDispatchData): void {
		const msg = branded.message(raw);
		for (const e of [...(this.byChannel.get(msg.channel_id) ?? [])]) {
			e.seen();
			e.onMessage?.(msg);
		}
	}

	/** how many messages and channels are watched (for tests) */
	get size(): number {
		return this.byMessage.size + this.byChannel.size;
	}
}

/**
 * This process's transient collectors, fed by src/bot/dispatcher.ts. In tests, a collector
 * for a guild whose events go to another bot process fails (the edge shards by guild;
 * collectors rely on that).
 */
export function createCollectors(guildState: GuildState): Collectors {
	return new Collectors(
		env.test ? { ownsGuild: (guildId) => guildState.has(guildId) } : {},
	);
}
