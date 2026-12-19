// The dashboards (nix/monitoring/dashboards.mts), recording rules and alerts only use
// metrics the bot and the edge really export, and the fixture the monitoring VM test serves
// in place of the bot (nix/tests/monitoring-fixtures/) matches what they export today. The
// dashboards' label selectors match the fixture's series (a typo in a label value would
// otherwise only show in the VM test, which CI doesn't run).
//
// UPDATE_MONITORING_FIXTURES=1 writes the fixture from this run's scrapes; record it on
// Postgres (TEST_PG_URL) so the Postgres-only series are in it.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { dashboards } from "../../nix/monitoring/dashboards.mts";
import { storedDeleteRule } from "../harness/features/autodelete";
import { freePort, useBot } from "../harness/bot";
import { idNamed } from "../harness/layout";
import { forfeitGame } from "../harness/conversation";

const ROOT = path.resolve(__dirname, "../..");
const MONITORING = path.join(ROOT, "nix/monitoring");
const FIXTURES = path.join(ROOT, "nix/tests/monitoring-fixtures");

/** Written by systemd units through node_exporter's textfile collector (nix/monitoring.nix). */
const TEXTFILE = [
	"interpunct_build_info",
	"interpunct_deploy_timestamp_seconds",
	"interpunct_backup_last_success_timestamp_seconds",
	"interpunct_heartbeat_last_success_timestamp_seconds",
];

const botPort = await freePort();
const edgePort = await freePort();

/** Metric names a scrape declares (`# TYPE`), with a histogram's series names. */
function families(text: string): Set<string> {
	const out = new Set<string>();
	for (const m of text.matchAll(/^# TYPE (\S+) (\S+)$/gm)) {
		out.add(m[1]!);
		if (m[2] === "histogram")
			for (const s of ["_bucket", "_sum", "_count"]) out.add(m[1] + s);
	}
	return out;
}
/** Metric names that have at least one sample. */
function sampled(text: string): Set<string> {
	return new Set(
		[...text.matchAll(/^([a-zA-Z_:][a-zA-Z0-9_:]*)[{ ]/gm)].map(
			(m) => m[1]!,
		),
	);
}

/** Every PromQL expression of the dashboards (panels and annotations). */
function dashboardExprs(): string[] {
	const out: string[] = [];
	for (const json of Object.values(dashboards)) {
		const d = json as {
			panels: { targets?: { expr: string }[] }[];
			annotations: { list: { expr?: string }[] };
		};
		for (const p of d.panels)
			for (const t of p.targets ?? []) out.push(t.expr);
		for (const a of d.annotations.list) if (a.expr) out.push(a.expr);
	}
	return out;
}
const names = (text: string, prefix: string) =>
	new Set(
		[
			...text.matchAll(
				new RegExp(`\\b${prefix}[a-z0-9_]+(:[a-z0-9_]+)*`, "g"),
			),
		].map((m) => m[0]),
	);

describe("monitoring", () => {
	const t = useBot({
		env: {
			INTERPUNCT_METRICS_PORT: String(botPort),
			INTERPUNCT_STATS_SECONDS: "1",
			INTERPUNCT_USAGE_FLUSH_SECONDS: "1",
		},
		edgeEnv: { INTERPUNCT_EDGE_METRICS_PORT: String(edgePort) },
	});

	it("dashboards, recording rules and alerts use only exported metrics; the VM fixture is current", async () => {
		t.bot.allowErrorLogs();
		// traffic, so that most series have samples (for the fixture)
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const auto = guild.addChannel("auto");
		const member = guild.addUser("member");
		// an autodelete rule and a welcome message, as their panels store them
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete, member_messages) values (?, 'ip!', ?, ?)",
			[
				guild.id,
				JSON.stringify({
					rules: [storedDeleteRule(1, 1000, { channels: [auto.id] })],
					nextId: 2,
				}),
				JSON.stringify({
					welcome: {
						message: "hi {Mention}",
						channel: general.id,
					},
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const say = async (text: string) => {
			const start = t.discord.mark();
			t.discord.userSends(general, guild.owner, text);
			await t.discord.waitForBotMessage(general, { after: start });
		};
		await say("ip!help");
		await say("ip!nosuchcommand");
		await say("ip!crash");
		// a timed event (the autodelete) queued and run
		const doomed = t.discord.userSends(auto, member, "bye");
		await vi.waitFor(() => expect(doomed.deleted).toBe(true), {
			timeout: 5000,
		});
		await say("ip!remindme 1s hi");
		// a game, joined and given up (buttons: component interactions; the game metrics)
		await say("ip!tictactoe");
		const press = (name: string, user: typeof member) => {
			const game = t.discord.botMessagesIn(general).at(-1)!;
			const id = idNamed(game, name);
			return t.discord.waitForInteractionResponse(
				t.discord.clickButton(game, user, id),
				{ timeout: 8_000 },
			);
		};
		await press("join", member);
		// giving up asks first: its confirmation's button ends the game
		const game = t.discord.botMessagesIn(general).at(-1)!;
		await forfeitGame(
			t.discord,
			game,
			guild.owner,
			idNamed(game, "give_up"),
		);
		const start = t.discord.mark();
		guild.addMember(t.discord.createUser("joiner"));
		await t.discord.waitForBotMessage(general, { after: start });
		const ix = t.discord.slashCommand(general, member, "ping");
		await t.discord.waitForInteractionResponse(ix, { timeout: 8_000 });
		const other = t.discord.createGuild();
		other.addChannel("general");
		t.discord.deliverGuild(other);
		other.addMember(t.discord.createUser("newbie"));
		t.discord.botRemovedFromGuild(other);

		let bot = "";
		let edge = "";
		await vi.waitFor(
			async () => {
				bot = await (
					await fetch(`http://127.0.0.1:${botPort}/metrics`)
				).text();
				edge = await (
					await fetch(`http://127.0.0.1:${edgePort}/metrics`)
				).text();
				expect(bot).toMatch(/^interpunct_usage_today\{/m);
				expect(bot).toMatch(
					/^interpunct_error_fingerprints\{state="new"\} [1-9]/m,
				);
				expect(bot).toMatch(
					/^interpunct_usage_guilds\{metric="member_message"/m,
				);
				// the reminder was delivered
				expect(bot).toMatch(
					/^interpunct_timed_events_finished_total\{kind="send_pm",result="ok"\} 1/m,
				);
				expect(bot).toMatch(
					/^interpunct_game_moves_count\{game="tictactoe"\} 1/m,
				);
			},
			{ timeout: 15_000, interval: 500 },
		);
		const exported = new Set([
			...families(bot),
			...families(edge),
			...TEXTFILE,
		]);

		const queries = dashboardExprs().join("\n");
		const recording = fs.readFileSync(
			path.join(MONITORING, "recording.yml"),
			"utf8",
		);
		const alerts = fs.readFileSync(
			path.join(MONITORING, "alerts.yml"),
			"utf8",
		);
		for (const [what, text] of [
			["dashboards", queries],
			["recording rules", recording],
			["alerts", alerts],
		] as [string, string][])
			for (const name of names(text, "interpunct_"))
				expect(exported, `${what}: ${name}`).toContain(name);
		// the long-term series the dashboards read are recorded
		const recorded = new Set(
			[...recording.matchAll(/record: (\S+)/g)].map((m) => m[1]),
		);
		for (const name of names(queries, "interpunct:"))
			expect(recorded, name).toContain(name);

		if (process.env.UPDATE_MONITORING_FIXTURES) {
			fs.mkdirSync(FIXTURES, { recursive: true });
			fs.writeFileSync(path.join(FIXTURES, "bot.prom"), bot);
			fs.writeFileSync(path.join(FIXTURES, "edge.prom"), edge);
		}
		const fixture =
			fs.readFileSync(path.join(FIXTURES, "bot.prom"), "utf8") +
			fs.readFileSync(path.join(FIXTURES, "edge.prom"), "utf8");
		// no names the bot no longer exports, and a sample for every metric a dashboard uses
		// (so each panel returns data in the VM test)
		for (const name of families(fixture))
			expect(exported, `fixture: ${name}`).toContain(name);
		const inFixture = sampled(fixture);
		for (const name of names(queries, "interpunct_"))
			if (!TEXTFILE.includes(name))
				expect(inFixture, `fixture has no sample of ${name}`).toContain(
					name,
				);
		expect(fixture).not.toMatch(/(?<![\d.])\d{17,20}(?![\d.])/);
		// Prometheus sets `job` and `instance` itself (a metric's own would be renamed)
		expect(bot + edge).not.toMatch(/[{,](job|instance)="/);
		for (const id of [guild.id, other.id, general.id, member.id])
			expect(fixture).not.toContain(id);
	});
});

/** Selectors that may match nothing in the fixture: no data is the normal state. */
const MAY_MATCH_NOTHING = new Set([
	// only while Discord rate-limits the bot
	'interpunct_rest_requests_total{status="429"}',
]);

/** The fixture's series: name and labels. */
function fixtureSeries(): { name: string; labels: Map<string, string> }[] {
	const text =
		fs.readFileSync(path.join(FIXTURES, "bot.prom"), "utf8") +
		fs.readFileSync(path.join(FIXTURES, "edge.prom"), "utf8");
	return [...text.matchAll(/^([a-zA-Z_:][\w:]*)(?:\{(.*)\})? /gm)].map(
		(m) => ({
			name: m[1]!,
			labels: new Map(
				[...(m[2] ?? "").matchAll(/(\w+)="((?:[^"\\]|\\.)*)"/g)].map(
					(l) => [l[1]!, l[2]!],
				),
			),
		}),
	);
}

describe("monitoring dashboards", () => {
	it("every label selector of a dashboard matches a series of the VM fixture", () => {
		const series = fixtureSeries();
		const unmatched: string[] = [];
		for (const expr of dashboardExprs()) {
			// a selector may match nothing where the query falls back to 0
			if (expr.includes("or vector(0)")) continue;
			for (const [selector, name, matchers] of expr.matchAll(
				/(interpunct_\w+)\{([^}]*)\}/g,
			)) {
				if (MAY_MATCH_NOTHING.has(selector)) continue;
				const checks = [
					...matchers!.matchAll(
						/(\w+)\s*(=~|!~|!=|=)\s*"((?:[^"\\]|\\.)*)"/g,
					),
				]
					// Prometheus adds these at scrape time
					.filter(
						([, label]) => label !== "job" && label !== "instance",
					)
					.map(([, label, op, value]) => {
						const re = new RegExp(`^(?:${value})$`);
						return (labels: Map<string, string>) => {
							const v = labels.get(label!) ?? "";
							if (op === "=") return v === value;
							if (op === "!=") return v !== value;
							if (op === "=~") return re.test(v);
							return !re.test(v);
						};
					});
				if (
					!series.some(
						(s) =>
							s.name === name &&
							checks.every((check) => check(s.labels)),
					)
				)
					unmatched.push(selector);
			}
		}
		expect(unmatched).toEqual([]);
	});
});
