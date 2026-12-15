// Feature-usage counters, for product decisions. They answer: do text/prefix commands
// need to stay, and which Message Content features are used, and by how many guilds.
//
// Counters only. What is stored: a UTC day, this bot process's index (the `process` column),
// a metric name, a key made
// of code-defined names (command names, invocation kinds, rule types, results) and two
// numbers. Never message content, user ids, guild ids, channel ids or names users chose
// (custom command names are counted as `custom_command`).
//
// Everything is aggregated in memory and written every DEFAULT_FLUSH_MS (INTERPUNCT_USAGE_FLUSH_SECONDS in tests; and on SIGTERM/SIGINT,
// see src/bot/app.ts) with one upsert per batch of rows, so there is no database write per
// command. Distinct guilds are counted with an in-memory Set of guild ids per (day,
// metric, key); only the Set's size is written, and the Sets of a day are dropped once
// that day is over and flushed.
//
// Table `usage_daily` (migrations/), one row per
// (day, process, metric, key):
//   count  += the number of events since the last flush
//   guilds  = greatest(stored, size of this process's Set): exact per process while the
//             process runs; after a restart mid-day it is a lower bound (max of the
//             two processes' counts), because the earlier ids are gone.
// Rolling 30-day distinct guilds (metrics ending in `_30d`): see ROLLING below.
//
// Queries: plans/usage-queries.md.

import { deleteInBatches } from "../db/batch-delete";
import { db, isPostgres } from "../db/knex";
import { log } from "./log";
import { commandFinished, retentionDeleted, usageEvent } from "./metrics";
import { env } from "../env";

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

/** Metrics other than the command ones; the key is always a code-defined name. */
export type EventMetric =
	| "custom_command" // key: list | command | sendpanel (the type, never the name)
	| "unknown_command" // key: replied | not_replied
	| "autodelete" // key: the rule type that matched (channel, user, role, prefix, textonly, counting)
	| "message_content" // key: a feature that only works with the Message Content intent
	| "ticket" // key: opened | closed
	| "member_message" // key: welcome | goodbye (a message sent for a member joining or leaving)
	| "element_stale" // key: redrawn | refused (a press on a stored element that couldn't act)
	| "error_hidden"; // key: never | admins (a text command's error the commandErrors setting hid)

const DEFAULT_FLUSH_MS = 5 * 60 * 1000;
const TABLE = "usage_daily";
const ROLLING_DAYS = 30;
// Rows older than this are deleted (by bot process 0, once a day): a bit over a year, so a
// month can still be compared with the same month a year earlier.
const RETENTION_DAYS = 400;
// Metrics that also keep a rolling 30-day set of guild ids (cheap: a few keys each, one
// map entry per guild). Written as `<metric>_30d` rows: `guilds` = distinct guilds over
// the 30 days ending on `day`, `count` = how many of those days this process saw (only
// rows with count = 30 cover a full window; a restart starts the window over).
const ROLLING = new Set([
	"kind",
	"active",
	"message_content",
	"custom_command",
	"autodelete",
	"error_hidden",
	"ticket",
	"member_message",
]);

type Entry = {
	day: string;
	metric: string;
	key: string;
	delta: number;
	guildIds: Set<string>;
	writtenGuilds: number;
};

const entries = new Map<string, Entry>();
/** `${metric}\0${key}` → guild id → day number (days since epoch) it was last seen */
const rolling = new Map<string, Map<string, number>>();
let processIndex = 0;
let started = false;
let processStartDay = dayNumber(Date.now());
let flushChain: Promise<void> = Promise.resolve();
let lastPurgeDay = -1;

function dayNumber(ms: number): number {
	return Math.floor(ms / 86_400_000);
}
function dayString(dayNum: number): string {
	return new Date(dayNum * 86_400_000).toISOString().slice(0, 10);
}

function record(
	metric: string,
	key: string,
	guildId: string | undefined,
): void {
	if (!started) return;
	const today = dayNumber(Date.now());
	const day = dayString(today);
	const id = day + "\0" + metric + "\0" + key;
	let entry = entries.get(id);
	if (!entry) {
		entry = {
			day,
			metric,
			key,
			delta: 0,
			guildIds: new Set(),
			writtenGuilds: 0,
		};
		entries.set(id, entry);
	}
	entry.delta += 1;
	if (guildId) {
		entry.guildIds.add(guildId);
		if (ROLLING.has(metric)) {
			const rid = metric + "\0" + key;
			let m = rolling.get(rid);
			if (!m) rolling.set(rid, (m = new Map<string, number>()));
			m.set(guildId, today);
		}
	}
}

/** A command was invoked (counted as soon as it is dispatched). */
export function countInvocation(
	kind: InvocationKind,
	command: string,
	guildId: string | undefined,
): void {
	record("kind", kind, guildId);
	record("command", kind + "|" + command, guildId);
	// distinct guilds using any command (`kind` rows count a guild once per kind)
	record("active", "any", guildId);
}

/** A command finished. `command` is the same name passed to countInvocation. */
export function countResult(
	kind: InvocationKind,
	command: string,
	result: UsageResult,
	guildId: string | undefined,
): void {
	commandFinished(kind, command, result);
	record("result", kind + "|" + command + "|" + result, guildId);
}

export function countEvent(
	metric: EventMetric,
	key: string,
	guildId: string | undefined,
): void {
	usageEvent(metric, key);
	record(metric, key, guildId);
}

type Row = {
	day: string;
	process: number;
	metric: string;
	key: string;
	count: number;
	guilds: number;
};

async function upsert(rows: Row[], mode: "add" | "max"): Promise<void> {
	if (rows.length === 0) return;
	const knex = db();
	const max = isPostgres(knex) ? "greatest" : "max"; // SQLite's 2-arg max()
	const merged = (col: string) =>
		knex.raw(`${max}(??, ??)`, [TABLE + "." + col, "excluded." + col]);
	for (let i = 0; i < rows.length; i += 100) {
		await knex(TABLE)
			.insert(rows.slice(i, i + 100))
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

async function doFlush(): Promise<void> {
	const today = dayNumber(Date.now());
	const todayStr = dayString(today);

	const taken: { entry: Entry; delta: number }[] = [];
	const rows: Row[] = [];
	for (const entry of entries.values()) {
		if (entry.delta === 0 && entry.guildIds.size === entry.writtenGuilds)
			continue;
		taken.push({ entry, delta: entry.delta });
		rows.push({
			day: entry.day,
			process: processIndex,
			metric: entry.metric,
			key: entry.key,
			count: entry.delta,
			guilds: entry.guildIds.size,
		});
		entry.delta = 0;
	}

	const rollingRows: Row[] = [];
	const windowDays = Math.min(ROLLING_DAYS, today - processStartDay + 1);
	for (const [rid, guilds] of rolling) {
		for (const [gid, seen] of guilds)
			if (seen <= today - ROLLING_DAYS) guilds.delete(gid);
		const [metric, key] = rid.split("\0");
		rollingRows.push({
			day: todayStr,
			process: processIndex,
			metric: metric + "_30d",
			// rid is always metric + "\0" + key
			key: key!,
			count: windowDays,
			guilds: guilds.size,
		});
	}

	try {
		await upsert(rows, "add");
		await upsert(rollingRows, "max");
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
	for (const [id, entry] of entries) {
		if (entry.day !== todayStr && entry.delta === 0) entries.delete(id);
	}

	if (processIndex === 0 && lastPurgeDay !== today) {
		lastPurgeDay = today;
		// whole days at a time (the key is day, process, metric and key)
		const deleted = await deleteInBatches(
			TABLE,
			(q) => q.where("day", "<", dayString(today - RETENTION_DAYS)),
			{ key: "day" },
		);
		retentionDeleted("usage_daily", deleted);
		if (deleted)
			log.info("usage: deleted old rows", {
				rows: deleted,
				older_than_days: RETENTION_DAYS,
			});
	}
}

/** Write the counters now. Flushes run one after another, never concurrently. */
export function flushUsage(): Promise<void> {
	if (!started) return Promise.resolve();
	const p = flushChain.then(doFlush);
	// the caller gets this flush's error through `p`; the chain only orders the next flush
	flushChain = p.catch(() => {});
	return p;
}

/**
 * Start counting. `index` is this bot process's index, stored as `process` (each process
 * owns its rows).
 * INTERPUNCT_USAGE_FLUSH_SECONDS overrides the 5-minute flush interval (tests).
 */
export function startUsage(index: number): void {
	if (started) return;
	started = true;
	processIndex = index;
	processStartDay = dayNumber(Date.now());
	const seconds = env.usageFlushSeconds;
	const flushMs = seconds ? seconds * 1000 : DEFAULT_FLUSH_MS;
	setInterval(() => {
		flushUsage().catch((e: unknown) =>
			log.error("usage flush failed", { err: e }),
		);
	}, flushMs).unref();
}
