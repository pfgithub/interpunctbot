// Product and growth numbers read from the database: what only exists as a current state
// (guilds that configured a feature, table sizes, error fingerprints) and today's usage
// totals from usage_daily.
//
// Every DEFAULT_INTERVAL_MS (15 minutes) one bot process reads them and exports them as
// gauges on its /metrics (src/observability/metrics.ts), so Grafana gets them through
// Prometheus: Grafana has no database access, and nothing here depends on which database
// runs (Postgres or SQLite). Prometheus
// keeps them for the long-term charts (nix/monitoring.nix). They are also written to
// `stats_daily` (one row per day and key, overwritten during the day), so the history is in
// the database and its backups too; every process writes its own guild count there.
//
// What leaves the database here: counts per code-defined name (feature, table, rule type,
// usage metric and key). Never ids, names or content.

import { DEFAULT_PREFIX } from "../db/guild-row";
import { db, isPostgres } from "../db/connection";
import { TABLES, type TableName } from "../db/tables";
import { logger } from "./log";
import { Gauge } from "../lib/prometheus";
import { registry } from "./metrics";
import { env } from "../env";
import type { UsageMetric } from "./command-usage";
import { DAY_MS, utcDate, utcDay } from "../lib/utc-day";

const log = logger("stats");

const DEFAULT_INTERVAL_MS = 15 * 60_000;
const TABLE = "stats_daily";

/** usage_daily metrics exported as today's totals (not `result`: interpunct_commands_total has it live). */
const USAGE_METRICS: readonly UsageMetric[] = [
	"kind",
	"command",
	"active",
	"custom_command",
	"unknown_command",
	"autodelete",
	"message_content",
	"ticket",
	"member_message",
];

const usageToday = new Gauge(
	registry,
	"interpunct_usage_today",
	"Today's (UTC) count so far per usage_daily metric and key, all bot processes (written every 5 minutes, read every 15).",
	["metric", "key"],
);
const usageGuilds = new Gauge(
	registry,
	"interpunct_usage_guilds",
	"Distinct guilds per usage_daily metric and key: today (UTC) so far, or over the last 30 days for `<metric>_30d`.",
	["metric", "key"],
);
const configuredGuilds = new Gauge(
	registry,
	"interpunct_configured_guilds",
	"Guilds that configured a feature (the guilds table).",
	["feature"],
);
const autodeleteRules = new Gauge(
	registry,
	"interpunct_autodelete_rules",
	"Autodelete rules of all guilds, by kind: what a delete rule deletes (all, chat, prefix), publish, or inert.",
	["type"],
);
const dbRows = new Gauge(
	registry,
	"interpunct_db_rows",
	"Rows per table (Postgres: the planner's estimate, pg_class.reltuples).",
	["table"],
);
const dbBytes = new Gauge(
	registry,
	"interpunct_db_table_bytes",
	"Size of each table with its indexes and TOAST data (Postgres only).",
	["table"],
);
const gamesActive = new Gauge(
	registry,
	"interpunct_games_active",
	"Game boards and other persistent components used in the last `1d` / `7d` (the elements table's last_used).",
	["window"],
);
const errorFingerprints = new Gauge(
	registry,
	"interpunct_error_fingerprints",
	"Distinct error fingerprints seen today (UTC): `new` (first seen today: a new bug) or `repeat`.",
	["state"],
);
const guildDeletionsPending = new Gauge(
	registry,
	"interpunct_guild_deletions_pending",
	"Servers the bot was removed from whose data deletion is still pending (guild_deletions).",
);

/**
 * The database-wide numbers, each both a gauge and stats_daily rows: the rows' metric → the
 * gauge, and the label the row's key goes in.
 */
const STAT_GAUGES = {
	configured_guilds: { gauge: configuredGuilds, label: "feature" },
	autodelete_rules: { gauge: autodeleteRules, label: "type" },
	db_rows: { gauge: dbRows, label: "table" },
	db_table_bytes: { gauge: dbBytes, label: "table" },
	games_active: { gauge: gamesActive, label: "window" },
	error_fingerprints: { gauge: errorFingerprints, label: "state" },
} as const;

/** A stats_daily row: a database-wide number, or this process's guild count. */
type StatRow = {
	metric: keyof typeof STAT_GAUGES | "guilds";
	key: string;
	value: number;
};

/** Sets the database-wide gauges to the rows' values (each gauge holds only those). */
function exportGauges(rows: readonly StatRow[]): void {
	for (const { gauge } of Object.values(STAT_GAUGES)) gauge.clear();
	for (const { metric, key, value } of rows) {
		if (metric === "guilds") continue;
		const { gauge, label } = STAT_GAUGES[metric];
		gauge.set({ [label]: key }, value);
	}
}
/** A JSON column: a string (SQLite, text columns) or already parsed (Postgres json columns). */
function parse(json: unknown): unknown {
	if (json != null && typeof json === "object") return json;
	if (typeof json !== "string" || json === "") return undefined;
	try {
		return JSON.parse(json);
	} catch {
		return undefined;
	}
}

type MemberMessage = {
	message?: unknown;
	channel?: unknown;
	inSystemChannel?: unknown;
};

/** Guilds per configured feature, and autodelete rules by type, from the guilds table. */
async function configured(): Promise<{
	features: Map<string, number>;
	ruleTypes: Map<string, number>;
}> {
	// only rows that set something: most guilds keep every default, and reading all of them
	// every 15 minutes is the cost of this function
	const rows = (await db()("guilds")
		.select(
			"prefix",
			"autodelete",
			"ticket",
			"member_messages",
			"custom_commands",
			"autoban",
		)
		.where((q) => {
			void q
				.whereNotIn("prefix", ["", DEFAULT_PREFIX])
				.orWhereNotNull("autodelete")
				.orWhereNotNull("ticket")
				.orWhereNotNull("member_messages")
				.orWhereNotNull("custom_commands")
				.orWhereNotNull("autoban");
		})) as Record<string, unknown>[];
	const features = new Map<string, number>(
		[
			"prefix",
			"autodelete",
			"ticket",
			"welcome",
			"goodbye",
			"custom_commands",
			"autoban",
		].map((f) => [f, 0]),
	);
	const ruleTypes = new Map<string, number>();
	const has = (feature: string) =>
		features.set(feature, (features.get(feature) ?? 0) + 1);
	for (const r of rows) {
		if (
			typeof r.prefix === "string" &&
			r.prefix &&
			r.prefix !== DEFAULT_PREFIX
		)
			has("prefix");
		const rules = (parse(r.autodelete) as { rules?: unknown } | undefined)
			?.rules;
		if (Array.isArray(rules) && rules.length) {
			has("autodelete");
			for (const rule of rules as {
				type?: unknown;
				messages?: { type?: unknown };
			}[]) {
				// a delete rule's kind is what it deletes (src/bot/features/autodelete/storage.ts)
				const kind =
					rule?.type === "delete" ? rule.messages?.type : rule?.type;
				const type =
					typeof kind === "string" && /^[a-z_]{1,20}$/.test(kind)
						? kind
						: "_other";
				ruleTypes.set(type, (ruleTypes.get(type) ?? 0) + 1);
			}
		}
		if (r.ticket != null) has("ticket");
		const messages = parse(r.member_messages) as
			| Record<"welcome" | "goodbye", MemberMessage | undefined>
			| undefined;
		// on when it has a text and a channel (src/bot/features/welcome/storage.ts)
		const on = (m: MemberMessage | undefined) =>
			!!m?.message && (!!m.channel || !!m.inSystemChannel);
		if (on(messages?.welcome)) has("welcome");
		if (on(messages?.goodbye)) has("goodbye");
		const lists = parse(r.custom_commands);
		if (lists && typeof lists === "object" && Object.keys(lists).length)
			has("custom_commands");
		const screening = parse(r.autoban);
		if (Array.isArray(screening) && screening.length) has("autoban");
	}
	return { features, ruleTypes };
}

/** The `n` of a `count({ n: "*" })` query. */
async function count(q: PromiseLike<unknown[]>): Promise<number> {
	const [row] = (await q) as ({ n?: string | number } | undefined)[];
	return Number(row?.n ?? 0);
}

/** Rows (and bytes, on Postgres) per table. */
async function tableSizes(): Promise<{
	rows: Map<string, number>;
	bytes: Map<string, number>;
}> {
	const knex = db();
	const rows = new Map<string, number>();
	const bytes = new Map<string, number>();
	if (isPostgres(knex)) {
		const res: { table: string; rows: string; bytes: string }[] =
			await knex("pg_class as c")
				.join("pg_namespace as n", "n.oid", "c.relnamespace")
				.whereRaw("n.nspname = current_schema()")
				.where("c.relkind", "r")
				.whereIn("c.relname", Object.keys(TABLES))
				.select(
					"c.relname as table",
					knex.raw("c.reltuples::bigint as rows"),
					knex.raw("pg_total_relation_size(c.oid) as bytes"),
				);
		for (const r of res) {
			let n = Number(r.rows);
			// -1: never analyzed yet (a new or small table): count it
			if (n < 0) n = await count(knex(r.table).count({ n: "*" }));
			rows.set(r.table, n);
			bytes.set(r.table, Number(r.bytes));
		}
	} else {
		for (const table of Object.keys(TABLES) as TableName[]) {
			if (!(await knex.schema.hasTable(table))) continue;
			rows.set(table, await count(knex(table).count({ n: "*" })));
		}
	}
	return { rows, bytes };
}

/**
 * Reads the database-wide numbers: sets today's usage gauges and the pending deletions, and
 * returns the rest as stats_daily rows.
 */
async function loadStats(now: number): Promise<StatRow[]> {
	const knex = db();
	const out: StatRow[] = [];
	const day = utcDate(utcDay(now));
	const today = utcDay(now) * DAY_MS;

	const usage: {
		metric: string;
		key: string;
		count: string | number;
		guilds: string | number;
	}[] = await knex("usage_daily")
		.where("day", day)
		.whereIn("metric", [
			...USAGE_METRICS,
			...USAGE_METRICS.map((m) => m + "_30d"),
		])
		.groupBy("metric", "key")
		.select("metric", "key")
		.sum({ count: "count", guilds: "guilds" });
	usageToday.clear();
	usageGuilds.clear();
	for (const r of usage) {
		if (!r.metric.endsWith("_30d"))
			usageToday.set({ metric: r.metric, key: r.key }, Number(r.count));
		usageGuilds.set({ metric: r.metric, key: r.key }, Number(r.guilds));
	}

	const { features, ruleTypes } = await configured();
	for (const [feature, n] of features)
		out.push({ metric: "configured_guilds", key: feature, value: n });
	for (const [type, n] of ruleTypes)
		out.push({ metric: "autodelete_rules", key: type, value: n });

	const sizes = await tableSizes();
	for (const [table, n] of sizes.rows)
		out.push({ metric: "db_rows", key: table, value: n });
	for (const [table, n] of sizes.bytes)
		out.push({ metric: "db_table_bytes", key: table, value: n });

	for (const [window, ms] of [
		["1d", DAY_MS],
		["7d", 7 * DAY_MS],
	] as const) {
		const n = await count(
			knex("elements")
				.where("last_used", ">=", now - ms)
				.count({ n: "*" }),
		);
		out.push({ metric: "games_active", key: window, value: n });
	}

	const fingerprints = (state: "new" | "repeat") =>
		count(
			knex
				.from(
					knex("error_reports")
						.select("fingerprint")
						.groupBy("fingerprint")
						.havingRaw("max(last_seen) >= ?", [today])
						.havingRaw(
							state === "new"
								? "min(first_seen) >= ?"
								: "min(first_seen) < ?",
							[today],
						)
						.as("f"),
				)
				.count({ n: "*" }),
		);
	for (const state of ["new", "repeat"] as const) {
		const n = await fingerprints(state);
		out.push({ metric: "error_fingerprints", key: state, value: n });
	}

	guildDeletionsPending.set(
		{},
		await count(knex("guild_deletions").count({ n: "*" })),
	);
	return out;
}

async function saveStats(
	processIndex: number,
	now: number,
	rows: StatRow[],
): Promise<void> {
	if (!rows.length) return;
	const day = utcDate(utcDay(now));
	await db()(TABLE)
		.insert(rows.map((r) => ({ day, process: processIndex, ...r })))
		.onConflict(["day", "process", "metric", "key"])
		.merge(["value"]);
}

export type StatsOptions = {
	/** This bot process's index (its stats_daily rows). */
	processIndex: number;
	/** Whether this process reads the database-wide numbers (one process per bot does). */
	readsDatabase: boolean;
	/** Guilds this process has (0 until its shards are ready: not written then). */
	guildCount: () => number;
};

let started = false;
/**
 * Start reading and writing the stats: shortly after start, then every 15 minutes
 * (INTERPUNCT_STATS_SECONDS overrides, for tests).
 */
export function startStats(opts: StatsOptions): void {
	if (started) return;
	started = true;
	const seconds = env.statsSeconds;
	const intervalMs = seconds ? seconds * 1000 : DEFAULT_INTERVAL_MS;
	let running = false;
	const run = async () => {
		if (running) return;
		running = true;
		try {
			const now = Date.now();
			const rows: StatRow[] = [];
			if (opts.readsDatabase) {
				rows.push(...(await loadStats(now)));
				exportGauges(rows);
			}
			const guilds = opts.guildCount();
			if (guilds > 0)
				rows.push({ metric: "guilds", key: "all", value: guilds });
			await saveStats(opts.processIndex, now, rows);
		} finally {
			running = false;
		}
	};
	const tick = () => {
		run().catch((e: unknown) => log.warn("update failed", { err: e }));
	};
	setTimeout(tick, Math.min(intervalMs, 30_000)).unref();
	setInterval(tick, intervalMs).unref();
}
