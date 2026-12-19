// Timed events: work a feature schedules for later (ctx.schedule), run by the timed events
// scheduler (src/jobs/timed-events.ts). An event due in a minute or more is a row
// in the database and survives restarts; a sooner one is a timer in the process that
// scheduled it, as the scheduler keeps them.
//
// A stored event runs in the scheduler's process (the first bot process), which need not
// be the one that holds the guild: its ctx.guilds may not know the guild, so `run` reads
// what it needs from Discord (ctx.discord) and the database, not from the gateway cache.
//
// A feature declares each kind once (`timedEvent`) and lists it in its `timedEvents`.
// The stored data is the payload as JSON, read back with the kind's `parse`: rows outlive
// the code that wrote them, so a payload that no longer makes sense is refused there.

import type { Ctx, Runtime } from "./context";
import type { GuildId } from "../../lib/snowflake";
import { MAX_EVENT_KEY } from "../../jobs/timed-events";

/**
 * What a timed event's handler gets: the guild and Discord, no user or channel. `guilds`
 * may not know the guild (a stored event runs in the scheduler's process).
 */
export type BackgroundCtx = Pick<
	Ctx,
	| "guilds"
	| "discord"
	| "elements"
	| "schedule"
	| "isScheduled"
	| "cancelScheduled"
	| "findScheduled"
	| "count"
	| "now"
	| "t"
	| "guildT"
> & {
	readonly guild: NonNullable<Ctx["guild"]>;
};

export type TimedEvent<P> = {
	/** stored with each event and its metrics label; never renamed (rows keep it) */
	kind: string;
	/** The stored data as the payload; undefined if it makes no sense. */
	parse(data: unknown): P | undefined;
	/** `event.due`: when it was due (ms); later if the bot was offline then */
	run(
		ctx: BackgroundCtx,
		payload: P,
		event: { readonly due: number },
	): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the registry holds kinds of every payload type
export type AnyTimedEvent = TimedEvent<any>;

export type ScheduleOpts = {
	/** milliseconds from now */
	in: number;
	/**
	 * the guild it belongs to, when it isn't the ctx's: a button in a DM about a server's
	 * event (an id from the bot's own custom_id or stored data, never from user text)
	 */
	guildId?: GuildId;
	/** what finds it again to cancel it or check it waits (at most 100 characters), e.g. "TICKET_AUTOCLOSE:<channel>" */
	key: string;
};

/** An event waiting to run (ctx.findScheduled): its key, when it's due (ms) and its payload. */
export type Scheduled<P> = { key: string; due: number; payload: P };

export function timedEvent<P>(def: TimedEvent<P>): TimedEvent<P> {
	if (!/^\w+$/.test(def.kind))
		throw new Error("bad timed event kind: " + def.kind);
	return def;
}

/** Schedules `event` in a guild (timed events belong to a guild: its data deletion clears them). */
async function schedule<P>(
	runtime: Runtime,
	guildId: string | undefined,
	event: TimedEvent<P>,
	payload: P,
	opts: ScheduleOpts,
): Promise<void> {
	if (guildId === undefined)
		throw new Error(`timed event ${event.kind}: not in a guild`);
	if (opts.key.length > MAX_EVENT_KEY)
		throw new Error(`timed event ${event.kind}: key too long`);
	await runtime.schedule(guildId, event.kind, payload, opts);
}

export function createBackgroundCtx(
	runtime: Runtime,
	guildId: string,
): BackgroundCtx {
	return {
		guild: { id: guildId as GuildId, settings: runtime.settings(guildId) },
		...ctxWithoutGuild(runtime, guildId),
	};
}

/**
 * The parts of a ctx that need no user or channel, for work in `guildId` (if any): what a
 * timed event's ctx has besides its guild, and what every command's ctx shares with it
 * (context.ts createCtx).
 */
export function ctxWithoutGuild(
	runtime: Runtime,
	guildId: string | undefined,
	/** the server's Discord locale, when the payload says it */
	guildLocale?: string,
): Omit<BackgroundCtx, "guild"> {
	const guildT = runtime.catalog(guildLocale);
	return {
		t: guildT,
		guildT,
		guilds: runtime.guilds,
		discord: runtime.discord,
		elements: runtime.elements,
		schedule: (event, payload, opts) =>
			schedule(runtime, opts.guildId ?? guildId, event, payload, opts),
		isScheduled: (key) => runtime.isScheduled(key),
		cancelScheduled: (key) => runtime.cancelScheduled(key),
		async findScheduled(event, keyPrefix, opts) {
			const guild = opts?.guildId ?? guildId;
			if (guild === undefined) return [];
			const found = await runtime.findScheduled(guild, keyPrefix);
			return found.flatMap(({ key, due, kind, data }) => {
				if (kind !== event.kind) return [];
				const payload = event.parse(data);
				return payload === undefined ? [] : [{ key, due, payload }];
			});
		},
		count: (metric, key) => runtime.usage.event(metric, key, guildId),
		now: () => runtime.now(),
	};
}

/** Runs a stored event; throws if its kind is unknown or its data doesn't parse. */
export async function runTimedEvent(
	runtime: Runtime,
	events: ReadonlyMap<string, AnyTimedEvent>,
	guildId: string,
	kind: string,
	data: unknown,
	due: number,
): Promise<void> {
	const event = events.get(kind);
	if (!event) throw new Error("unknown timed event kind: " + kind);
	const payload: unknown = event.parse(data);
	if (payload === undefined)
		throw new Error(`timed event ${kind}: data doesn't parse`);
	await event.run(createBackgroundCtx(runtime, guildId), payload, { due });
}
