// The Grafana dashboards, described panel by panel; Grafana gets the JSON this builds.
//
//   node nix/monitoring/dashboards.mts OUT_DIR   writes OUT_DIR/<uid>.json (nix/monitoring.nix)
//
// tests/scenarios/monitoring.test.ts imports `dashboards` to check every query against the
// metrics the bot and the edge export. Panels flow left to right in rows of 24 columns, as
// Grafana lays them out; a `row` starts a new line. Plain TypeScript Node runs as it is
// (types only, no enums or other syntax that needs a build).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

type Target = { expr: string; legend?: string; instant?: true };

type Common = {
	title: string;
	description?: string;
	/** width (of 24 columns) and height */
	size: [number, number];
	/** read the long-term Prometheus (the `interpunct:*` aggregates kept for 2 years) */
	longterm?: true;
	interval?: string;
	timeFrom?: string;
	unit?: string;
	targets: Target[];
};

type Panel =
	| { type: "row"; title: string }
	| ({
			type: "timeseries";
			/** lines (the default), bars, or filled areas */
			draw?: "bars" | "areas";
			stacked?: true;
	  } & Common)
	| ({
			type: "stat";
			/** colour from each threshold up; default one blue step */
			steps?: [string, number | null][];
			textMode?: "name";
	  } & Common)
	| ({ type: "bargauge" } & Common);

const q = (expr: string, legend?: string): Target =>
	legend === undefined ? { expr } : { expr, legend };
/** a query read at the panel's end time only (a bar gauge's current values) */
const instant = (expr: string, legend?: string): Target => ({
	...q(expr, legend),
	instant: true,
});
const row = (title: string): Panel => ({ type: "row", title });
const timeseries = (
	p: Omit<Extract<Panel, { type: "timeseries" }>, "type">,
): Panel => ({
	type: "timeseries",
	...p,
});
const stat = (p: Omit<Extract<Panel, { type: "stat" }>, "type">): Panel => ({
	type: "stat",
	...p,
});
const bargauge = (
	p: Omit<Extract<Panel, { type: "bargauge" }>, "type">,
): Panel => ({
	type: "bargauge",
	...p,
});

type Dashboard = {
	uid: string;
	title: string;
	description?: string;
	/** how often the page reloads */
	refresh: string;
	/** the time range it opens with, e.g. "now-24h" */
	from: string;
	panels: Panel[];
};

const main: Dashboard = {
	uid: "interpunct",
	title: "inter·punct",
	refresh: "1m",
	from: "now-24h",
	panels: [
		row("Overview"),
		stat({
			title: "Bot processes up",
			size: [4, 4],
			unit: "percentunit",
			steps: [
				["red", null],
				["green", 1],
			],
			targets: [
				q('sum(up{job="interpunct"}) / count(up{job="interpunct"})'),
			],
		}),
		stat({
			title: "Gateways ready",
			size: [4, 4],
			unit: "percentunit",
			steps: [
				["red", null],
				["green", 1],
			],
			targets: [
				q(
					'sum(interpunct_gateway_ready{job="interpunct"}) / count(up{job="interpunct"})',
				),
			],
		}),
		stat({
			title: "Commands / min",
			size: [4, 4],
			steps: [["green", null]],
			targets: [q("sum(rate(interpunct_commands_total[5m])) * 60")],
		}),
		stat({
			title: "Command errors",
			size: [4, 4],
			unit: "percentunit",
			steps: [
				["green", null],
				["orange", 0.02],
				["red", 0.05],
			],
			targets: [
				q(
					'sum(rate(interpunct_commands_total{result="error"}[15m])) / sum(rate(interpunct_commands_total[15m]))',
				),
			],
		}),
		stat({
			title: "Bot RSS (all bot processes)",
			size: [4, 4],
			unit: "bytes",
			steps: [["green", null]],
			targets: [
				q('sum(process_resident_memory_bytes{job="interpunct"})'),
			],
		}),
		stat({
			title: "RAM available",
			size: [4, 4],
			unit: "percentunit",
			steps: [
				["red", null],
				["orange", 0.1],
				["green", 0.2],
			],
			targets: [
				q(
					"node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes",
				),
			],
		}),
		row("Gateway"),
		timeseries({
			title: "Gateway events / s by type",
			size: [12, 8],
			unit: "ops",
			draw: "areas",
			stacked: true,
			targets: [
				q(
					"sum by (type) (rate(interpunct_gateway_events_total[5m]))",
					"{{type}}",
				),
			],
		}),
		timeseries({
			title: "Gateway ping by bot process",
			size: [12, 8],
			unit: "s",
			targets: [
				q(
					'interpunct_gateway_ping_seconds{job="interpunct"}',
					"process {{process}}",
				),
			],
		}),
		timeseries({
			title: "Connection changes",
			description: "ready / resumed / reconnecting / disconnected",
			size: [12, 8],
			targets: [
				q(
					"sum by (event) (increase(interpunct_gateway_connection_events_total[$__rate_interval]))",
					"{{event}}",
				),
			],
		}),
		timeseries({
			title: "Gateway ready by bot process",
			size: [12, 8],
			targets: [
				q(
					'interpunct_gateway_ready{job="interpunct"}',
					"process {{process}}",
				),
			],
		}),
		row("Commands"),
		timeseries({
			title: "Commands / min by result",
			size: [12, 8],
			draw: "areas",
			stacked: true,
			targets: [
				q(
					"sum by (result) (rate(interpunct_commands_total[5m])) * 60",
					"{{result}}",
				),
			],
		}),
		timeseries({
			title: "Commands / min by invocation kind",
			size: [12, 8],
			draw: "areas",
			stacked: true,
			targets: [
				q(
					"sum by (kind) (rate(interpunct_commands_total[5m])) * 60",
					"{{kind}}",
				),
			],
		}),
		timeseries({
			title: "Top commands (1h)",
			size: [12, 8],
			targets: [
				q(
					"topk(15, sum by (command) (increase(interpunct_commands_total[1h])))",
					"{{command}}",
				),
			],
		}),
		timeseries({
			title: "Errors / min by source",
			size: [12, 8],
			targets: [
				q(
					"sum by (source) (rate(interpunct_errors_total[5m])) * 60",
					"{{source}}",
				),
				q(
					"sum(rate(interpunct_unhandled_rejections_total[5m])) * 60",
					"unhandled rejections",
				),
			],
		}),
		row("Discord REST"),
		timeseries({
			title: "REST responses / s by status",
			size: [12, 8],
			unit: "ops",
			draw: "areas",
			stacked: true,
			targets: [
				q(
					"sum by (status) (rate(interpunct_rest_requests_total[5m]))",
					"{{status}}",
				),
			],
		}),
		timeseries({
			title: "429s and rate-limit waits / min",
			size: [12, 8],
			targets: [
				q(
					'sum by (route) (rate(interpunct_rest_requests_total{status="429"}[5m])) * 60',
					"429 {{route}}",
				),
				q(
					"sum by (scope) (rate(interpunct_rest_ratelimit_waits_total[5m])) * 60",
					"wait ({{scope}})",
				),
			],
		}),
		timeseries({
			title: "Top routes (1h)",
			size: [12, 8],
			targets: [
				q(
					"topk(15, sum by (method, route) (increase(interpunct_rest_requests_total[1h])))",
					"{{method}} {{route}}",
				),
			],
		}),
		timeseries({
			title: "Edge proxy refusals",
			description:
				"The edge: requests refused (route not allowed, forbidden mention). Should stay at 0.",
			size: [12, 8],
			targets: [
				q(
					"sum by (reason) (increase(interpunct_edge_refused_total[$__rate_interval]))",
					"{{reason}}",
				),
			],
		}),
		row("Processes"),
		timeseries({
			title: "RSS by bot process",
			size: [12, 8],
			unit: "bytes",
			targets: [
				q(
					'process_resident_memory_bytes{job="interpunct"}',
					"process {{process}}",
				),
			],
		}),
		timeseries({
			title: "V8 heap used by bot process",
			size: [12, 8],
			unit: "bytes",
			targets: [
				q(
					'nodejs_heap_bytes{job="interpunct",kind="used"}',
					"process {{process}}",
				),
			],
		}),
		timeseries({
			title: "Event-loop lag p99 by bot process",
			size: [12, 8],
			unit: "s",
			targets: [
				q(
					'nodejs_eventloop_lag_seconds{job="interpunct",quantile="0.99"}',
					"process {{process}}",
				),
			],
		}),
		timeseries({
			title: "CPU by bot process",
			size: [12, 8],
			unit: "percentunit",
			targets: [
				q(
					'rate(process_cpu_seconds_total{job="interpunct"}[5m])',
					"process {{process}}",
				),
			],
		}),
		row("Timed events"),
		timeseries({
			title: "Pending in the database",
			size: [12, 8],
			targets: [q("interpunct_timed_events_db_pending", "{{state}}")],
		}),
		timeseries({
			title: "Pending in memory (lost on restart)",
			size: [12, 8],
			targets: [
				q("sum(interpunct_timed_events_memory_pending)", "memory"),
			],
		}),
		timeseries({
			title: "Start lag p90",
			size: [12, 8],
			unit: "s",
			targets: [
				q(
					"histogram_quantile(0.9, sum by (le, store) (rate(interpunct_timed_event_lag_seconds_bucket[15m])))",
					"{{store}}",
				),
			],
		}),
		timeseries({
			title: "Finished / min by kind and result",
			size: [12, 8],
			targets: [
				q(
					"sum by (kind, result) (rate(interpunct_timed_events_finished_total[5m])) * 60",
					"{{kind}} {{result}}",
				),
			],
		}),
		row("Host and database"),
		timeseries({
			title: "Memory",
			size: [12, 8],
			unit: "bytes",
			targets: [
				q(
					"node_memory_MemTotal_bytes - node_memory_MemAvailable_bytes",
					"used",
				),
				q("node_memory_MemTotal_bytes", "total"),
				q(
					"node_memory_SwapTotal_bytes - node_memory_SwapFree_bytes",
					"swap used",
				),
			],
		}),
		timeseries({
			title: "CPU",
			size: [12, 8],
			unit: "percentunit",
			targets: [
				q(
					'1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m]))',
					"busy",
				),
			],
		}),
		timeseries({
			title: "Disk free",
			size: [12, 8],
			unit: "percentunit",
			targets: [
				q(
					'node_filesystem_avail_bytes{fstype!~"tmpfs|ramfs|overlay|squashfs"} / node_filesystem_size_bytes{fstype!~"tmpfs|ramfs|overlay|squashfs"}',
					"{{mountpoint}}",
				),
			],
		}),
		timeseries({
			title: "Network",
			size: [12, 8],
			unit: "Bps",
			targets: [
				q(
					'sum(rate(node_network_receive_bytes_total{device!="lo"}[5m]))',
					"in",
				),
				q(
					'sum(rate(node_network_transmit_bytes_total{device!="lo"}[5m]))',
					"out",
				),
			],
		}),
		timeseries({
			title: "Postgres connections",
			size: [12, 8],
			targets: [
				q(
					'sum by (state) (pg_stat_activity_count{datname="interpunct"})',
					"{{state}}",
				),
			],
		}),
		timeseries({
			title: "Postgres database size",
			size: [12, 8],
			unit: "bytes",
			targets: [
				q('pg_database_size_bytes{datname="interpunct"}', "interpunct"),
			],
		}),
		timeseries({
			title: "Postgres transactions / s",
			size: [12, 8],
			unit: "ops",
			targets: [
				q(
					'rate(pg_stat_database_xact_commit{datname="interpunct"}[5m])',
					"commit",
				),
				q(
					'rate(pg_stat_database_xact_rollback{datname="interpunct"}[5m])',
					"rollback",
				),
			],
		}),
	],
};

const usage: Dashboard = {
	uid: "interpunct-usage",
	title: "inter·punct usage",
	description:
		"How the bot is used and growing. Panels marked (1 year) read the long-term Prometheus.",
	refresh: "5m",
	from: "now-7d",
	panels: [
		row("Guilds"),
		stat({
			title: "Guilds",
			description:
				"Guilds the bot is in, from the gateway (the edge: READY's guilds plus joins, minus removals; unavailable ones included).",
			size: [4, 4],
			targets: [q("sum(interpunct_edge_guilds)")],
		}),
		stat({
			title: "Joined (24 h)",
			size: [4, 4],
			targets: [
				q(
					'sum(increase(interpunct_edge_guild_events_total{event="joined"}[1d]))',
				),
			],
		}),
		stat({
			title: "Removed (24 h)",
			description:
				"GUILD_DELETE without `unavailable`: the bot was kicked, or the server was deleted (Discord doesn't tell them apart).",
			size: [4, 4],
			targets: [
				q(
					'sum(increase(interpunct_edge_guild_events_total{event="removed"}[1d]))',
				),
			],
		}),
		stat({
			title: "Active today",
			description:
				"Guilds with at least one command today (UTC), from usage_daily.",
			size: [4, 4],
			targets: [
				q('max(interpunct_usage_guilds{metric="active",key="any"})'),
			],
		}),
		stat({
			title: "Active (30 days)",
			description:
				"Guilds with at least one command in the last 30 days. After a restart the window starts over (usage_daily's `_30d` rows), so this is a lower bound for a while.",
			size: [4, 4],
			targets: [
				q(
					'max(interpunct_usage_guilds{metric="active_30d",key="any"})',
				),
			],
		}),
		stat({
			title: "Members (approx.)",
			description:
				"member_count on GUILD_CREATE, plus joins minus leaves.",
			size: [4, 4],
			targets: [q("sum(interpunct_edge_guild_members)")],
		}),
		timeseries({
			title: "Guilds per shard",
			description:
				"Shard balance; Discord allows at most 2,500 guilds per shard.",
			size: [12, 8],
			targets: [
				q("sum by (shard) (interpunct_edge_guilds)", "shard {{shard}}"),
				q(
					"sum(interpunct_edge_guilds_unavailable)",
					"unavailable (all shards)",
				),
			],
		}),
		timeseries({
			title: "Joins, removals and data deletions",
			description:
				"Per hour. Data deletions run 10 minutes after a removal, once Discord confirms the bot is gone (src/jobs/guild-deletion.ts).",
			size: [12, 8],
			interval: "1h",
			draw: "bars",
			targets: [
				q(
					"sum by (event) (increase(interpunct_edge_guild_events_total[1h]))",
					"{{event}}",
				),
				q(
					'sum(increase(interpunct_edge_guild_events_total{event="joined"}[1h])) - sum(increase(interpunct_edge_guild_events_total{event="removed"}[1h]))',
					"net",
				),
				q(
					"sum by (result) (increase(interpunct_guild_data_deletions_total[1h]))",
					"data deletion: {{result}}",
				),
			],
		}),
		timeseries({
			title: "Guilds and active guilds (1 year)",
			description:
				"Long-term Prometheus (5-minute aggregates, kept two years).",
			size: [12, 8],
			longterm: true,
			interval: "1d",
			timeFrom: "1y",
			targets: [
				q("interpunct:guilds:sum", "guilds"),
				q(
					'interpunct:usage_guilds{metric="active_30d",key="any"}',
					"active in 30 days",
				),
				q(
					'max_over_time(interpunct:usage_guilds{metric="active",key="any"}[1d])',
					"active that day",
				),
			],
		}),
		timeseries({
			title: "Joins and removals per day (1 year)",
			size: [12, 8],
			longterm: true,
			interval: "1d",
			timeFrom: "1y",
			draw: "bars",
			targets: [
				q(
					"avg_over_time(interpunct:guild_events:rate5m[1d]) * 86400",
					"{{event}}",
				),
			],
		}),
		row("Feature usage"),
		timeseries({
			title: "Commands per day by invocation kind (1 year)",
			description:
				"From usage_daily: prefix (default or custom), mention, DM, slash, context menu, component. The text-vs-slash split decides whether text commands stay (plans/usage-queries.md).",
			size: [12, 8],
			longterm: true,
			interval: "1d",
			timeFrom: "1y",
			draw: "bars",
			stacked: true,
			targets: [
				q(
					'max_over_time(interpunct:usage_today{metric="kind"}[1d])',
					"{{key}}",
				),
			],
		}),
		timeseries({
			title: "Share of text commands (1 year)",
			size: [12, 8],
			longterm: true,
			interval: "1d",
			timeFrom: "1y",
			unit: "percentunit",
			targets: [
				q(
					'sum(max_over_time(interpunct:usage_today{metric="kind",key=~"prefix_default|prefix_custom|mention|dm"}[1d])) / sum(max_over_time(interpunct:usage_today{metric="kind"}[1d]))',
					"text",
				),
			],
		}),
		timeseries({
			title: "Top commands per day",
			size: [12, 8],
			interval: "1d",
			draw: "bars",
			targets: [
				q(
					"topk(15, sum by (command) (increase(interpunct_commands_total[1d])))",
					"{{command}}",
				),
			],
		}),
		timeseries({
			title: "Commands per day by kind",
			size: [12, 8],
			interval: "1d",
			draw: "bars",
			stacked: true,
			targets: [
				q(
					"sum by (kind) (increase(interpunct_commands_total[1d]))",
					"{{kind}}",
				),
			],
		}),
		bargauge({
			title: "Guilds using each feature (30 days)",
			description:
				"Distinct guilds over the last 30 days, per feature (usage_daily `_30d` rows).",
			size: [12, 8],
			targets: [
				instant(
					'max by (metric, key) (interpunct_usage_guilds{metric=~"(ticket|member_message|autodelete|custom_command|message_content)_30d"})',
					"{{metric}} {{key}}",
				),
			],
		}),
		bargauge({
			title: "Guilds that configured a feature",
			description:
				"From the guilds table: custom prefix, autodelete rules, tickets, welcome/goodbye messages, custom commands, autoban.",
			size: [12, 8],
			targets: [
				instant(
					"max by (feature) (interpunct_configured_guilds)",
					"{{feature}}",
				),
			],
		}),
		timeseries({
			title: "Guilds using each feature, 30-day window (1 year)",
			size: [12, 8],
			longterm: true,
			interval: "1d",
			timeFrom: "1y",
			targets: [
				q(
					'interpunct:usage_guilds{metric=~"(ticket|member_message|autodelete|custom_command|message_content)_30d"}',
					"{{metric}} {{key}}",
				),
			],
		}),
		timeseries({
			title: "Configured features (1 year)",
			size: [12, 8],
			longterm: true,
			interval: "1d",
			timeFrom: "1y",
			targets: [q("interpunct:configured_guilds", "{{feature}}")],
		}),
		timeseries({
			title: "Autodelete: deletes and matches / min",
			description:
				"Deletes run (timed events), rule matches by type, and matches in channels where the bot lacks Manage Messages (`paused` / `resumed`: a rule paused for that).",
			size: [12, 8],
			targets: [
				q(
					'sum(rate(interpunct_timed_events_finished_total{kind="delete_message"}[5m])) * 60',
					"deleted",
				),
				q(
					'sum by (key) (rate(interpunct_usage_events_total{metric="autodelete"}[5m])) * 60',
					"match: {{key}}",
				),
				q(
					"sum by (state) (rate(interpunct_autodelete_permission_total[5m])) * 60",
					"permission: {{state}}",
				),
			],
		}),
		timeseries({
			title: "Autodelete rules by type",
			size: [12, 8],
			stacked: true,
			targets: [
				q("max by (type) (interpunct_autodelete_rules)", "{{type}}"),
			],
		}),
		timeseries({
			title: "Tickets, welcome/goodbye, reminders per day",
			size: [12, 8],
			interval: "1d",
			draw: "bars",
			targets: [
				q(
					'sum by (metric, key) (increase(interpunct_usage_events_total{metric=~"ticket|member_message"}[1d]))',
					"{{metric}} {{key}}",
				),
				q(
					'sum(increase(interpunct_timed_events_queued_total{kind="send_pm"}[1d]))',
					"reminders set",
				),
				q(
					'sum(increase(interpunct_timed_events_finished_total{kind="send_pm",result="ok"}[1d]))',
					"reminders delivered",
				),
			],
		}),
		timeseries({
			title: "Games",
			description:
				"Game boards used (the elements table's last_used, all persistent components) and purged after 90 days unused; button presses per component handler (game presses count as GAME).",
			size: [12, 8],
			targets: [
				q(
					"max by (window) (interpunct_games_active)",
					"boards used in {{window}}",
				),
				q(
					'sum(increase(interpunct_retention_deleted_total{data="elements"}[1d]))',
					"purged (90 days unused) per day",
				),
				q(
					'topk(10, sum by (command) (increase(interpunct_commands_total{kind="component"}[1d])))',
					"button presses/day: {{command}}",
				),
			],
		}),
		timeseries({
			title: "Message Content features: guilds per day",
			description:
				"Guilds using features that need the Message Content intent (for the intent application).",
			size: [12, 8],
			targets: [
				q(
					'max by (key) (interpunct_usage_guilds{metric="message_content"})',
					"{{key}}",
				),
				q(
					'max by (key) (interpunct_usage_guilds{metric="message_content_30d"})',
					"{{key}} (30 days)",
				),
			],
		}),
		timeseries({
			title: "Unknown commands per day",
			description:
				"Prefix messages that aren't a command, by whether the bot replied. What people typed is never recorded.",
			size: [12, 8],
			interval: "1d",
			draw: "bars",
			targets: [
				q(
					'sum by (key) (increase(interpunct_usage_events_total{metric="unknown_command"}[1d]))',
					"{{key}}",
				),
			],
		}),
		timeseries({
			title: "Games started, ended and abandoned per day",
			description:
				"Per game (src/bot/features/games): started; ended, by how (won, tie, gave up, canceled before anyone joined, nobody won); abandoned: never ended and deleted after 90 days without a press. Started minus ended is the games still going or left unfinished.",
			size: [12, 8],
			interval: "1d",
			targets: [
				q(
					"sum by (game) (increase(interpunct_games_started_total[1d]))",
					"started: {{game}}",
				),
				q(
					"sum by (game, how) (increase(interpunct_games_ended_total[1d]))",
					"ended ({{how}}): {{game}}",
				),
				q(
					"sum by (game) (increase(interpunct_games_abandoned_total[1d]))",
					"abandoned: {{game}}",
				),
			],
		}),
		timeseries({
			title: "Game length: median moves",
			description:
				"The median number of presses that changed the board, over the button games that ended in the last 7 days, per game.",
			size: [12, 8],
			targets: [
				q(
					"histogram_quantile(0.5, sum by (game, le) (increase(interpunct_game_moves_bucket[7d])))",
					"{{game}}",
				),
			],
		}),
		row("Interactions and Discord REST"),
		timeseries({
			title: "Interaction response time",
			description:
				"From the interaction arriving on the gateway to Discord answering the bot's initial response (measured in the edge). Discord's limit is 3 s.",
			size: [12, 8],
			unit: "s",
			targets: [
				q(
					"histogram_quantile(0.5, sum by (le) (rate(interpunct_edge_interaction_response_seconds_bucket[5m])))",
					"p50",
				),
				q(
					"histogram_quantile(0.95, sum by (le) (rate(interpunct_edge_interaction_response_seconds_bucket[5m])))",
					"p95",
				),
				q(
					"histogram_quantile(0.99, sum by (le) (rate(interpunct_edge_interaction_response_seconds_bucket[5m])))",
					"p99",
				),
			],
		}),
		timeseries({
			title: "Late and failed interactions / min",
			description:
				"`unknown_interaction`: answered after the 3 s limit (Discord's 10062); `unanswered`: no initial response within 15 minutes.",
			size: [12, 8],
			targets: [
				q(
					'sum by (type, result) (rate(interpunct_edge_interactions_total{result!="ok"}[5m])) * 60',
					"{{type}} {{result}}",
				),
			],
		}),
		timeseries({
			title: "Share of interactions deferred",
			size: [12, 8],
			unit: "percentunit",
			targets: [
				q(
					'(sum(rate(interpunct_edge_interaction_response_seconds_count{response=~"deferred_.*"}[15m])) or vector(0)) / sum(rate(interpunct_edge_interaction_response_seconds_count[15m]))',
					"deferred",
				),
			],
		}),
		timeseries({
			title: "Interaction p95 by type",
			size: [12, 8],
			unit: "s",
			targets: [
				q(
					"histogram_quantile(0.95, sum by (le, type) (rate(interpunct_edge_interaction_response_seconds_bucket[5m])))",
					"{{type}}",
				),
			],
		}),
		timeseries({
			title: "Discord REST response time p95 by route (top 10)",
			description:
				"Time until Discord's response headers, measured in the edge's REST proxy.",
			size: [12, 8],
			unit: "s",
			targets: [
				q(
					"topk(10, histogram_quantile(0.95, sum by (le, method, route) (rate(interpunct_edge_rest_duration_seconds_bucket[5m]))))",
					"{{method}} {{route}}",
				),
			],
		}),
		timeseries({
			title: "Discord REST response time",
			size: [12, 8],
			unit: "s",
			targets: [
				q(
					"histogram_quantile(0.5, sum by (le) (rate(interpunct_edge_rest_duration_seconds_bucket[5m])))",
					"p50",
				),
				q(
					"histogram_quantile(0.95, sum by (le) (rate(interpunct_edge_rest_duration_seconds_bucket[5m])))",
					"p95",
				),
			],
		}),
		timeseries({
			title: "Interaction response time (1 year)",
			size: [12, 8],
			longterm: true,
			interval: "1d",
			timeFrom: "1y",
			unit: "s",
			targets: [
				q(
					"avg_over_time(interpunct:interaction_response_seconds:p50[1d])",
					"p50 (daily mean)",
				),
				q(
					"avg_over_time(interpunct:interaction_response_seconds:p95[1d])",
					"p95 (daily mean)",
				),
			],
		}),
		timeseries({
			title: "Interactions per day by outcome (1 year)",
			size: [12, 8],
			longterm: true,
			interval: "1d",
			timeFrom: "1y",
			draw: "bars",
			stacked: true,
			targets: [
				q(
					"sum by (result) (avg_over_time(interpunct:interactions:rate5m[1d])) * 86400",
					"{{result}}",
				),
			],
		}),
		row("Deploys, gateway budget, backups"),
		stat({
			title: "Deployed commit",
			description:
				"From the deploy's current-rev (written after a healthy deploy). Deploys show as annotations on every graph.",
			size: [6, 4],
			textMode: "name",
			targets: [
				q("max by (commit) (interpunct_build_info)", "{{commit}}"),
			],
		}),
		stat({
			title: "Identifies left",
			description:
				"Gateway session starts left until the budget resets (GET /gateway/bot). Alerts below 25% and 5%.",
			size: [6, 4],
			steps: [
				["red", null],
				["orange", 50],
				["green", 250],
			],
			targets: [q("min(interpunct_edge_session_start_remaining)")],
		}),
		stat({
			title: "Last backup",
			description:
				"Age of the last successful restic backup. Alert after 26 h.",
			size: [6, 4],
			unit: "s",
			steps: [
				["green", null],
				["red", 93600],
			],
			targets: [
				q(
					"time() - max(interpunct_backup_last_success_timestamp_seconds)",
				),
			],
		}),
		stat({
			title: "Last heartbeat",
			description: "Age of the last uptime ping sent. Alert after 1 h.",
			size: [6, 4],
			unit: "s",
			steps: [
				["green", null],
				["red", 3600],
			],
			targets: [
				q(
					"time() - max(interpunct_heartbeat_last_success_timestamp_seconds)",
				),
			],
		}),
		timeseries({
			title: "Gateway identify budget",
			size: [12, 8],
			targets: [
				q("min(interpunct_edge_session_start_remaining)", "remaining"),
				q("max(interpunct_edge_session_start_total)", "per window"),
			],
		}),
		timeseries({
			title: "Retention: rows deleted per day",
			size: [12, 8],
			interval: "1d",
			draw: "bars",
			targets: [
				q(
					"sum by (data) (increase(interpunct_retention_deleted_total[1d]))",
					"{{data}}",
				),
			],
		}),
		row("Database"),
		timeseries({
			title: "Rows per table",
			description:
				"Postgres: the planner's estimate (pg_class.reltuples).",
			size: [12, 8],
			targets: [q("max by (table) (interpunct_db_rows)", "{{table}}")],
		}),
		timeseries({
			title: "Size per table",
			description:
				"Tables with their indexes and TOAST data (Postgres only).",
			size: [12, 8],
			unit: "bytes",
			targets: [
				q("max by (table) (interpunct_db_table_bytes)", "{{table}}"),
				q(
					'max(pg_database_size_bytes{datname="interpunct"})',
					"whole database",
				),
			],
		}),
		timeseries({
			title: "Database size and rows (1 year)",
			size: [12, 8],
			longterm: true,
			interval: "1d",
			timeFrom: "1y",
			unit: "bytes",
			targets: [q("interpunct:pg_database_bytes", "database bytes")],
		}),
		timeseries({
			title: "Rows per table (1 year)",
			size: [12, 8],
			longterm: true,
			interval: "1d",
			timeFrom: "1y",
			targets: [q("interpunct:db_rows", "{{table}}")],
		}),
		row("Errors"),
		timeseries({
			title: "Error fingerprints today",
			description:
				"Distinct fingerprints (source + message + top stack frame) seen today (UTC): `new` were first seen today (new bugs), `repeat` before.",
			size: [12, 8],
			targets: [
				q(
					"max by (state) (interpunct_error_fingerprints)",
					"{{state}}",
				),
			],
		}),
		bargauge({
			title: "Top error sources (24 h)",
			size: [12, 8],
			targets: [
				instant(
					"topk(10, sum by (source) (increase(interpunct_errors_total[1d])))",
					"{{source}}",
				),
			],
		}),
		timeseries({
			title: "New error fingerprints per day (1 year)",
			size: [12, 8],
			longterm: true,
			interval: "1d",
			timeFrom: "1y",
			draw: "bars",
			targets: [
				q(
					'max_over_time(interpunct:error_fingerprints{state="new"}[1d])',
					"new",
				),
				q(
					'max_over_time(interpunct:error_fingerprints{state="repeat"}[1d])',
					"repeat",
				),
			],
		}),
		row("Edge"),
		timeseries({
			title: "Mentions capped per hour",
			description:
				"Messages sent without their pings because the channel reached the mention cap.",
			size: [12, 8],
			targets: [
				q(
					"sum(increase(interpunct_edge_mentions_capped_total[1h]))",
					"capped",
				),
			],
		}),
		timeseries({
			title: "Refusals by route",
			description:
				"Any refusal is a bug or a compromise (alerts: ProxyRefused*). `_unmatched`: a route not on the allowlist; `_gateway`: a gateway message from a bot process.",
			size: [12, 8],
			targets: [
				q(
					"sum by (reason, method, route) (increase(interpunct_edge_refused_total[$__rate_interval]))",
					"{{reason}} {{method}} {{route}}",
				),
			],
		}),
		timeseries({
			title: "Bot processes connected",
			size: [12, 8],
			targets: [q("max(interpunct_edge_bot_connections)", "connections")],
		}),
		timeseries({
			title: "Long-term Prometheus",
			description:
				"The second Prometheus that keeps the `interpunct:*` aggregates for two years.",
			size: [12, 8],
			targets: [
				q('up{job="prometheus-longterm"}', "up"),
				q('count({__name__=~"interpunct:.+"})', "aggregate series"),
			],
		}),
	],
};

const PROMETHEUS = { type: "prometheus", uid: "prometheus" };
const LONGTERM = { type: "prometheus", uid: "prometheus-longterm" };

/** Deploy markers: when interpunct_build_info's commit changed (nix/monitoring.nix exports it). */
const DEPLOYS = {
	name: "Deploys",
	datasource: PROMETHEUS,
	enable: true,
	iconColor: "#8AB8FF",
	expr: "group by (commit) (interpunct_build_info) unless group by (commit) (interpunct_build_info offset 10m)",
	step: "1m",
	titleFormat: "Deploy",
	textFormat: "{{commit}}",
	tagKeys: "commit",
};

/** A dashboard as Grafana's JSON model. */
function build(d: Dashboard): object {
	let id = 0;
	let x = 0;
	let y = 0;
	let lineHeight = 0;
	const panels = d.panels.map((p) => {
		id++;
		if (p.type === "row") {
			if (x > 0) y += lineHeight;
			x = 0;
			lineHeight = 0;
			const at = { h: 1, w: 24, x: 0, y };
			y += 1;
			return {
				id,
				type: "row",
				title: p.title,
				gridPos: at,
				collapsed: false,
				panels: [],
			};
		}
		const [w, h] = p.size;
		if (x + w > 24) {
			y += lineHeight;
			x = 0;
			lineHeight = 0;
		}
		const gridPos = { h, w, x, y };
		x += w;
		lineHeight = Math.max(lineHeight, h);
		const datasource = p.longterm ? LONGTERM : PROMETHEUS;
		return {
			id,
			type: p.type,
			title: p.title,
			description: p.description ?? "",
			gridPos,
			datasource,
			...(p.interval ? { interval: p.interval } : {}),
			...(p.timeFrom ? { timeFrom: p.timeFrom } : {}),
			fieldConfig: { defaults: fieldDefaults(p), overrides: [] },
			options: panelOptions(p),
			targets: p.targets.map((t, i) => ({
				datasource,
				refId: String.fromCharCode(65 + i),
				expr: t.expr,
				...(t.legend === undefined ? {} : { legendFormat: t.legend }),
				...(t.instant ? { instant: true } : {}),
			})),
		};
	});
	return {
		uid: d.uid,
		title: d.title,
		...(d.description ? { description: d.description } : {}),
		tags: ["interpunct"],
		timezone: "utc",
		schemaVersion: 39,
		version: 1,
		editable: false,
		graphTooltip: 1,
		refresh: d.refresh,
		time: { from: d.from, to: "now" },
		templating: { list: [] },
		annotations: { list: [DEPLOYS] },
		links: [
			{
				title: "Dashboards",
				type: "dashboards",
				tags: ["interpunct"],
				asDropdown: false,
			},
		],
		panels,
	};
}

function fieldDefaults(p: Exclude<Panel, { type: "row" }>): object {
	const unit = p.unit ?? "short";
	switch (p.type) {
		case "timeseries":
			return {
				custom: {
					...(p.draw === "bars" ? { drawStyle: "bars" } : {}),
					fillOpacity:
						p.draw === "bars" ? 60 : p.draw === "areas" ? 30 : 10,
					lineWidth: 1,
					stacking: { mode: p.stacked ? "normal" : "none" },
				},
				unit,
			};
		case "stat":
			return {
				thresholds: {
					mode: "absolute",
					steps: (p.steps ?? [["blue", null]]).map(
						([color, value]) => ({ color, value }),
					),
				},
				unit,
			};
		case "bargauge":
			return {
				min: 0,
				thresholds: {
					mode: "absolute",
					steps: [{ color: "blue", value: null }],
				},
				unit,
			};
	}
}

function panelOptions(p: Exclude<Panel, { type: "row" }>): object {
	switch (p.type) {
		case "timeseries":
			return {
				legend: { displayMode: "list", placement: "bottom" },
				tooltip: { mode: "multi", sort: "desc" },
			};
		case "stat":
			return {
				colorMode: "value",
				graphMode: "area",
				reduceOptions: { calcs: ["lastNotNull"] },
				...(p.textMode ? { textMode: p.textMode } : {}),
			};
		case "bargauge":
			return {
				displayMode: "basic",
				orientation: "horizontal",
				reduceOptions: { calcs: ["lastNotNull"] },
				showUnfilled: true,
			};
	}
}

/** Every dashboard, as Grafana's JSON model, by uid. */
export const dashboards: Record<string, object> = Object.fromEntries(
	[main, usage].map((d) => [d.uid, build(d)]),
);

// run as a script (not imported by the tests): pathToFileURL escapes the path as
// import.meta.url does
if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	const out = process.argv[2];
	if (!out) throw new Error("usage: node dashboards.mts OUT_DIR");
	mkdirSync(out, { recursive: true });
	for (const [uid, json] of Object.entries(dashboards))
		writeFileSync(
			join(out, uid + ".json"),
			JSON.stringify(json, null, "\t") + "\n",
		);
}
