// Product and growth numbers read from the database (plans/modernization.md, "Monitoring:
// product and growth charts"): what only exists as a current state (guilds that configured
// a feature, table sizes, error fingerprints) and today's usage totals from usage_daily.
//
// Every STATS_INTERVAL the first bot process reads them and exports them as gauges on its
// /metrics (src/metrics.ts), so Grafana gets them through Prometheus: Grafana has no database
// access, and nothing here depends on which database runs (Postgres or SQLite). Prometheus
// keeps them for the long-term charts (nix/monitoring.nix). They are also written to
// `stats_daily` (one row per day and key, overwritten during the day), so the history is in
// the database and its backups too; every process writes its own guild count there.
//
// What leaves the database here: counts per code-defined name (feature, table, rule type,
// usage metric and key). Never ids, names or content.

import type { Knex } from "knex";
import { globalKnex } from "./db";
import { log } from "./log";
import { Gauge } from "./metrics";

const DEFAULT_INTERVAL_MS = 15 * 60_000;
const TABLE = "stats_daily";

/** usage_daily metrics exported as today's totals (not `result`: interpunct_commands_total has it live). */
const USAGE_METRICS = [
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
/** Tables whose size is exported. `errors` is the old error table, until it is dropped. */
const TABLES = [
	"guilds",
	"games",
	"elements",
	"timed_events_at2",
	"error_reports",
	"errors",
	"usage_daily",
	"stats_daily",
	"panels",
	"guild_deletions",
];

const usageToday = new Gauge(
	"interpunct_usage_today",
	"Today's (UTC) count so far per usage_daily metric and key, all bot processes (written every 5 minutes, read every 15).",
	["metric", "key"],
);
const usageGuilds = new Gauge(
	"interpunct_usage_guilds",
	"Distinct guilds per usage_daily metric and key: today (UTC) so far, or over the last 30 days for `<metric>_30d`.",
	["metric", "key"],
);
const configuredGuilds = new Gauge(
	"interpunct_configured_guilds",
	"Guilds that configured a feature (the guilds table).",
	["feature"],
);
const autodeleteRules = new Gauge(
	"interpunct_autodelete_rules",
	"Autodelete rules of all guilds, by type.",
	["type"],
);
const dbRows = new Gauge(
	"interpunct_db_rows",
	"Rows per table (Postgres: the planner's estimate, pg_class.reltuples).",
	["table"],
);
const dbBytes = new Gauge(
	"interpunct_db_table_bytes",
	"Size of each table with its indexes and TOAST data (Postgres only).",
	["table"],
);
const gamesActive = new Gauge(
	"interpunct_games_active",
	"Game boards and other persistent components used in the last `1d` / `7d` (the elements table's last_used).",
	["window"],
);
const errorFingerprints = new Gauge(
	"interpunct_error_fingerprints",
	"Distinct error fingerprints seen today (UTC): `new` (first seen today: a new bug) or `repeat`.",
	["state"],
);
const guildDeletionsPending = new Gauge(
	"interpunct_guild_deletions_pending",
	"Servers the bot was removed from whose data deletion is still pending (guild_deletions).",
);

type StatRow = { metric: string; key: string; value: number };

function dayStart(now: number): number {
	return Math.floor(now / 86_400_000) * 86_400_000;
}
function dayString(now: number): string {
	return new Date(now).toISOString().slice(0, 10);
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

/** Guilds per configured feature, and autodelete rules by type, from the guilds table. */
async function configured(): Promise<{
	features: Map<string, number>;
	ruleTypes: Map<string, number>;
}> {
	// only rows that set something: most guilds keep every default, and reading all of them
	// every 15 minutes is the cost of this function
	// (callbacks return nothing: a query builder is a thenable)
	const setText = (col: string) => (q: Knex.QueryBuilder) => {
		void q.whereNotNull(col).andWhere(col, "<>", "");
	};
	const rows: Record<string, unknown>[] = await globalKnex!("guilds")
		.select(
			"prefix",
			"autodelete",
			"ticket",
			"events",
			"welcome",
			"goodbye",
			"searchablePastebins",
			"quotes",
			"nameScreening2",
		)
		.where((q) => {
			void q
				.whereNotIn("prefix", ["", "ip!"])
				.orWhereNotNull("autodelete")
				.orWhereNotNull("ticket")
				.orWhereNotNull("events")
				.orWhereNotNull("searchablePastebins")
				.orWhereNotNull("nameScreening2")
				.orWhere(setText("welcome"))
				.orWhere(setText("goodbye"))
				.orWhere(setText("quotes"));
		});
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
		if (typeof r.prefix === "string" && r.prefix && r.prefix !== "ip!")
			has("prefix");
		const rules = (parse(r.autodelete) as { rules?: unknown } | undefined)
			?.rules;
		if (Array.isArray(rules) && rules.length) {
			has("autodelete");
			for (const rule of rules as { type?: unknown }[]) {
				const type =
					typeof rule?.type === "string" &&
					/^[a-z_]{1,20}$/.test(rule.type)
						? rule.type
						: "_other";
				ruleTypes.set(type, (ruleTypes.get(type) ?? 0) + 1);
			}
		}
		if (r.ticket != null) has("ticket");
		// the events column, or the older welcome/goodbye columns it replaces
		const events = parse(r.events) as
			| {
					userJoin?: { action?: unknown };
					userLeave?: { action?: unknown };
			  }
			| undefined;
		if (
			events?.userJoin
				? events.userJoin.action === "message"
				: !!r.welcome
		)
			has("welcome");
		if (
			events?.userLeave
				? events.userLeave.action === "message"
				: !!r.goodbye
		)
			has("goodbye");
		const lists = parse(r.searchablePastebins);
		if (
			(lists && typeof lists === "object" && Object.keys(lists).length) ||
			!!r.quotes
		)
			has("custom_commands");
		const screening = parse(r.nameScreening2);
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
	const knex = globalKnex!;
	const rows = new Map<string, number>();
	const bytes = new Map<string, number>();
	if (knex.client.config.client === "pg") {
		const res: { table: string; rows: string; bytes: string }[] =
			await knex("pg_class as c")
				.join("pg_namespace as n", "n.oid", "c.relnamespace")
				.whereRaw("n.nspname = current_schema()")
				.where("c.relkind", "r")
				.whereIn("c.relname", TABLES)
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
		for (const table of TABLES) {
			if (!(await knex.schema.hasTable(table))) continue;
			rows.set(table, await count(knex(table).count({ n: "*" })));
		}
	}
	return { rows, bytes };
}

/** Reads everything, sets the gauges, and returns the rows for stats_daily. */
async function collect(now: number): Promise<StatRow[]> {
	const knex = globalKnex!;
	const out: StatRow[] = [];
	const day = dayString(now);
	const today = dayStart(now);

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
	configuredGuilds.clear();
	for (const [feature, n] of features) {
		configuredGuilds.set({ feature }, n);
		out.push({ metric: "configured_guilds", key: feature, value: n });
	}
	autodeleteRules.clear();
	for (const [type, n] of ruleTypes) {
		autodeleteRules.set({ type }, n);
		out.push({ metric: "autodelete_rules", key: type, value: n });
	}

	const sizes = await tableSizes();
	dbRows.clear();
	dbBytes.clear();
	for (const [table, n] of sizes.rows) {
		dbRows.set({ table }, n);
		out.push({ metric: "db_rows", key: table, value: n });
	}
	for (const [table, n] of sizes.bytes) {
		dbBytes.set({ table }, n);
		out.push({ metric: "db_table_bytes", key: table, value: n });
	}

	for (const [window, ms] of [
		["1d", 86_400_000],
		["7d", 7 * 86_400_000],
	] as const) {
		const n = await count(
			knex("elements")
				.where("last_used", ">=", now - ms)
				.count({ n: "*" }),
		);
		gamesActive.set({ window }, n);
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
		errorFingerprints.set({ state }, n);
		out.push({ metric: "error_fingerprints", key: state, value: n });
	}

	guildDeletionsPending.set(
		{},
		await count(knex("guild_deletions").count({ n: "*" })),
	);
	return out;
}

async function write(
	shard: number,
	now: number,
	rows: StatRow[],
): Promise<void> {
	if (!rows.length) return;
	const day = dayString(now);
	await globalKnex!(TABLE)
		.insert(rows.map((r) => ({ day, shard, ...r })))
		.onConflict(["day", "shard", "metric", "key"])
		.merge(["value"]);
}

export type StatsOptions = {
	/** This bot process's index (its stats_daily rows). */
	process: number;
	/** The process that reads the database-wide numbers (one per bot). */
	first: boolean;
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
	const intervalMs = process.env.INTERPUNCT_STATS_SECONDS
		? +process.env.INTERPUNCT_STATS_SECONDS * 1000
		: DEFAULT_INTERVAL_MS;
	let running = false;
	const run = async () => {
		if (running || !globalKnex) return;
		running = true;
		try {
			const now = Date.now();
			const rows = opts.first ? await collect(now) : [];
			const guilds = opts.guildCount();
			if (guilds > 0)
				rows.push({ metric: "guilds", key: "all", value: guilds });
			await write(opts.process, now, rows);
		} finally {
			running = false;
		}
	};
	const tick = () => {
		run().catch((e: unknown) =>
			log.warn("stats: update failed", { err: e }),
		);
	};
	setTimeout(tick, Math.min(intervalMs, 30_000)).unref();
	setInterval(tick, intervalMs).unref();
}
