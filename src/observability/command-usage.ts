// Feature-usage counters, for product decisions. They answer: do text/prefix commands
// need to stay, and which Message Content features are used, and by how many guilds.
//
// Counters only. What is stored: a UTC day, this bot process's index (the `process`
// column), a metric name, a key made of code-defined names (command names, invocation
// kinds, rule types, results) and two numbers. Never message content, user ids, guild ids,
// channel ids or names users chose (custom command names are counted as `custom_command`).
//
// Everything is aggregated in memory and written every DEFAULT_FLUSH_MS
// (INTERPUNCT_USAGE_FLUSH_SECONDS in tests; and on SIGTERM/SIGINT, see src/bot/app.ts) with
// one upsert per batch of rows, so there is no database write per command. Distinct guilds
// are counted with an in-memory Set of guild ids per (day, metric, key); only the Set's
// size is written, and the Sets of a day are dropped once that day is over and flushed.
//
// Table `usage_daily` (migrations/), one row per (day, process, metric, key):
//   count  += the number of events since the last flush
//   guilds  = greatest(stored, size of this process's Set): exact per process while the
//             process runs; after a restart mid-day it is a lower bound (max of the
//             two processes' counts), because the earlier ids are gone.
// Rolling 30-day distinct guilds (metrics ending in `_30d`): see ROLLING_METRICS below.
// Old rows are deleted by src/jobs/retention.ts.
//
// Queries: plans/usage-queries.md.

import { db, isPostgres } from "../db/connection";
import type { Knex } from "knex";
import { logger } from "./log";
import { commandFinished, usageEvent } from "./bot-metrics";
import { env } from "../env";
import { utcDate, utcDay } from "../lib/utc-day";
import { MINUTE, SECOND } from "../lib/time-units";

const log = logger("usage");

/** How a command was invoked. */
export type InvocationKind =
	| "prefix_default" // ip!cmd (the default prefix, in a guild that didn't change it)
	| "prefix_custom" // a prefix the guild set
	| "mention" // @bot cmd: works without the Message Content intent
	| "dm" // a DM: no prefix needed (DMs always have content)
	| "slash"
	| "context_menu"
	| "component"; // buttons, select menus, modal submits
export type UsageResult =
	| "ok"
	| "error" // the command threw (the user saw an internal error)
	| "denied" // missing permissions (theirs or the bot's) or a disabled feature
	| "usage"; // the arguments didn't parse (the user was shown usage help)

/** Metrics other than the command ones (`event`, a feature's `ctx.count`); the key is always a code-defined name. */
const EVENT_METRICS = [
	"custom_command", // key: list | command | sendpanel (the type, never the name)
	"unknown_command", // key: replied | not_replied
	"autodelete", // key: what the matching rule deletes (all, chat, prefix), or publish
	"message_content", // key: a feature that only works with the Message Content intent
	"ticket", // key: opened | closed
	"member_message", // key: welcome | goodbye (a message sent for a member joining or leaving), or welcome_missed | goodbye_missed (one that couldn't be)
	"element_stale", // key: redrawn | refused | retired (a press on a stored element that couldn't act, or of a kind a redesign replaced)
	"error_hidden", // key: never | admins (a text command's error the commandErrors setting hid)
] as const;
export type EventMetric = (typeof EVENT_METRICS)[number];

/**
 * The usage_daily metrics: the command ones (`kind`: the invocation kind; `command`:
 * "kind|command"; `result`: "kind|command|result"; `active`: "any", a guild that used any
 * command) and the events.
 */
export const USAGE_METRICS = [
	"kind",
	"command",
	"result",
	"active",
	...EVENT_METRICS,
] as const;
export type UsageMetric = (typeof USAGE_METRICS)[number];

const DEFAULT_FLUSH_MS = 5 * MINUTE;
const TABLE = "usage_daily";
const ROLLING_DAYS = 30;
// Metrics that also keep a rolling 30-day set of guild ids (cheap: a few keys each, one
// map entry per guild). Written as `<metric>_30d` rows: `guilds` = distinct guilds over
// the 30 days ending on `day`, `count` = how many of those days this process saw (only
// rows with count = 30 cover a full window; a restart starts the window over).
export const ROLLING_METRICS: ReadonlySet<UsageMetric> = new Set<UsageMetric>([
	"kind",
	"active",
	"message_content",
	"custom_command",
	"autodelete",
	"error_hidden",
	"ticket",
	"member_message",
]);

/** One usage_daily row's counts not yet written. */
type Entry = {
	day: string;
	metric: UsageMetric;
	key: string;
	delta: number;
	guildIds: Set<string>;
	writtenGuilds: number;
};

/** A rolling metric and key's guilds: guild id → the day (utcDay) it was last seen. */
type Rolling = {
	metric: UsageMetric;
	key: string;
	lastSeen: Map<string, number>;
};

/** A map key of the parts (none holds a NUL). */
function entryId(...parts: string[]): string {
	return parts.join("\0");
}

/** A usage_daily row. */
type Row = {
	day: string;
	process: number;
	metric: string;
	key: string;
	count: number;
	guilds: number;
};

const UPSERT_BATCH = 100;

async function upsert(
	knex: Knex,
	rows: Row[],
	mode: "add" | "max",
): Promise<void> {
	if (rows.length === 0) return;
	const max = isPostgres(knex) ? "greatest" : "max"; // SQLite's 2-arg max()
	const merged = (col: string) =>
		knex.raw(`${max}(??, ??)`, [TABLE + "." + col, "excluded." + col]);
	for (let i = 0; i < rows.length; i += UPSERT_BATCH) {
		await knex(TABLE)
			.insert(rows.slice(i, i + UPSERT_BATCH))
			.onConflict(["day", "process", "metric", "key"])
			.merge({
				count:
					mode === "add"
						? knex.raw("?? + ??", [
								TABLE + ".count",
								"excluded.count",
							])
						: merged("count"),
				guilds: merged("guilds"),
			});
	}
}

/**
 * One bot process's counters, made once at startup (src/bot/app.ts). `processIndex` is
 * stored as `process`: each process owns its rows.
 */
export class UsageCounts {
	/** By day, metric and key (entryId). */
	private readonly entries = new Map<string, Entry>();
	/** By metric and key (entryId without a day). */
	private readonly rolling = new Map<string, Rolling>();
	private readonly startDay = utcDay(Date.now());
	private flushChain: Promise<void> = Promise.resolve();
	private flushTimer: NodeJS.Timeout | undefined;

	constructor(private readonly processIndex: number) {}

	/** A command was invoked (counted as soon as it is dispatched). */
	invocation(
		kind: InvocationKind,
		command: string,
		guildId: string | undefined,
	): void {
		this.record("kind", kind, guildId);
		this.record("command", kind + "|" + command, guildId);
		// distinct guilds using any command (`kind` rows count a guild once per kind)
		this.record("active", "any", guildId);
	}

	/** A command finished. `command` is the same name passed to `invocation`. */
	result(
		kind: InvocationKind,
		command: string,
		result: UsageResult,
		guildId: string | undefined,
	): void {
		commandFinished(kind, command, result);
		this.record("result", kind + "|" + command + "|" + result, guildId);
	}

	event(metric: EventMetric, key: string, guildId: string | undefined): void {
		usageEvent(metric, key);
		this.record(metric, key, guildId);
	}

	/**
	 * Write the counters every 5 minutes (INTERPUNCT_USAGE_FLUSH_SECONDS in tests) until
	 * `stop`.
	 */
	start(): void {
		if (this.flushTimer) return;
		const seconds = env.usageFlushSeconds;
		this.flushTimer = setInterval(
			() => {
				this.flush().catch((e: unknown) =>
					log.error("saving the counts failed", { err: e }),
				);
			},
			seconds ? seconds * SECOND : DEFAULT_FLUSH_MS,
		);
		this.flushTimer.unref();
	}

	stop(): void {
		clearInterval(this.flushTimer);
		this.flushTimer = undefined;
	}

	/** Write the counters now. Flushes run one after another, never concurrently. */
	flush(): Promise<void> {
		const p = this.flushChain.then(() => this.write());
		// the caller gets this flush's error through `p`; the chain only orders the next flush
		this.flushChain = p.catch(() => {});
		return p;
	}

	private record(
		metric: UsageMetric,
		key: string,
		guildId: string | undefined,
	): void {
		const today = utcDay(Date.now());
		const day = utcDate(today);
		const id = entryId(day, metric, key);
		let entry = this.entries.get(id);
		if (!entry) {
			entry = {
				day,
				metric,
				key,
				delta: 0,
				guildIds: new Set(),
				writtenGuilds: 0,
			};
			this.entries.set(id, entry);
		}
		entry.delta += 1;
		if (guildId) {
			entry.guildIds.add(guildId);
			if (ROLLING_METRICS.has(metric)) {
				const rid = entryId(metric, key);
				let r = this.rolling.get(rid);
				if (!r)
					this.rolling.set(
						rid,
						(r = { metric, key, lastSeen: new Map() }),
					);
				r.lastSeen.set(guildId, today);
			}
		}
	}

	private async write(): Promise<void> {
		const today = utcDay(Date.now());
		const todayStr = utcDate(today);

		const taken: { entry: Entry; delta: number }[] = [];
		const rows: Row[] = [];
		for (const entry of this.entries.values()) {
			if (
				entry.delta === 0 &&
				entry.guildIds.size === entry.writtenGuilds
			)
				continue;
			taken.push({ entry, delta: entry.delta });
			rows.push({
				day: entry.day,
				process: this.processIndex,
				metric: entry.metric,
				key: entry.key,
				count: entry.delta,
				guilds: entry.guildIds.size,
			});
			entry.delta = 0;
		}

		try {
			// one transaction: a failure leaves nothing written, so putting the counts back
			// can't count them twice
			const rolling = this.rollingRows(today);
			await db().transaction(async (trx) => {
				await upsert(trx, rows, "add");
				await upsert(trx, rolling, "max");
			});
		} catch (e) {
			// keep the counts for the next attempt
			for (const t of taken) t.entry.delta += t.delta;
			throw e;
		}
		for (const t of taken)
			t.entry.writtenGuilds = Math.max(
				t.entry.writtenGuilds,
				t.entry.guildIds.size,
			);
		// earlier days are complete once written: drop them and their guild id Sets
		for (const [id, entry] of this.entries) {
			if (entry.day !== todayStr && entry.delta === 0)
				this.entries.delete(id);
		}
	}

	/**
	 * The rolling 30-day rows for `today`: per counter, the servers seen in the last 30 days
	 * (fewer while the process is younger), forgetting the servers seen before that.
	 */
	private rollingRows(today: number): Row[] {
		const windowDays = Math.min(ROLLING_DAYS, today - this.startDay + 1);
		return [...this.rolling.values()].map(({ metric, key, lastSeen }) => {
			for (const [guildId, day] of lastSeen)
				if (day <= today - ROLLING_DAYS) lastSeen.delete(guildId);
			return {
				day: utcDate(today),
				process: this.processIndex,
				metric: metric + "_30d",
				key,
				count: windowDays,
				guilds: lastSeen.size,
			};
		});
	}
}
