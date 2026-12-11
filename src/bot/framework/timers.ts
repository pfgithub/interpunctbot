// Timed events: work a feature schedules for later (ctx.schedule), run by the timed events
// scheduler (src/fancy/lib/TimedEventsAt2.ts). An event due in a minute or more is a row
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

/**
 * What a timed event's handler gets: the guild and Discord, no user or channel. `guilds`
 * may not know the guild (a stored event runs in the scheduler's process).
 */
export type BackgroundCtx = Pick<
	Ctx,
	"guilds" | "discord" | "schedule" | "isScheduled" | "now"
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
	/** what cancels it (at most 100 characters), e.g. "TICKET_AUTOCLOSE:<channel>" */
	search: string;
};

export function timedEvent<P>(def: TimedEvent<P>): TimedEvent<P> {
	if (!/^\w+$/.test(def.kind))
		throw new Error("bad timed event kind: " + def.kind);
	return def;
}

/** Schedules `event` in a guild (timed events belong to a guild: its data deletion clears them). */
export async function schedule<P>(
	runtime: Runtime,
	guildId: string | undefined,
	event: TimedEvent<P>,
	payload: P,
	opts: ScheduleOpts,
): Promise<void> {
	if (guildId === undefined)
		throw new Error(`timed event ${event.kind}: not in a guild`);
	if (opts.search.length > 100)
		throw new Error(`timed event ${event.kind}: search too long`);
	await runtime.schedule(guildId, event.kind, payload, opts);
}

export function makeBackgroundCtx(
	runtime: Runtime,
	guildId: string,
): BackgroundCtx {
	return {
		guild: { id: guildId, settings: runtime.settings(guildId) },
		...withoutGuild(runtime, guildId),
	};
}

/**
 * What a gateway event hook (events.ts) gets beside the payload: like a background ctx,
 * but the guild is undefined for a message in DMs.
 */
export type EventCtx = Omit<BackgroundCtx, "guild"> & {
	readonly guild: Ctx["guild"];
};

export function makeEventCtx(
	runtime: Runtime,
	guildId: string | undefined,
): EventCtx {
	return guildId === undefined
		? { guild: undefined, ...withoutGuild(runtime, undefined) }
		: makeBackgroundCtx(runtime, guildId);
}

function withoutGuild(
	runtime: Runtime,
	guildId: string | undefined,
): Omit<BackgroundCtx, "guild"> {
	return {
		guilds: runtime.guilds,
		discord: runtime.discord,
		schedule: (event, payload, opts) =>
			schedule(runtime, guildId, event, payload, opts),
		isScheduled: (search) => runtime.isScheduled(search),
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
	await event.run(makeBackgroundCtx(runtime, guildId), payload, { due });
}
