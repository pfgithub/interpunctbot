// Starts the real bot (built/src/bot/main.js) and the edge as child processes against a FakeDiscord,
// with a fresh config dir and migrated database. No vitest here: the scenario tests use it
// through useBot() (bot.ts), and the demo server (demo/) runs it as a plain node script.

import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Knex } from "knex";
import type { FakeDiscord } from "./fake-discord.ts";
import type { TestEvent } from "../src/observability/test-events.ts";
import { botFlags } from "./node-flags.ts";
import { botEntry, removeConfigDir, writeConfig } from "./start-bot/config.ts";
import { COVERAGE_DIR } from "./start-bot/coverage.ts";
import { startEdge, type Edge } from "./start-bot/edge.ts";
import {
	listenForEvents,
	eventsFromOutput,
	reportsEvents,
	waitForEvent,
	type EventMatch,
	type Events,
	type ReceivedEvent,
	type WaitOptions,
} from "./start-bot/events.ts";
import {
	migrateTestDb,
	PG_URL,
	queryTestDb,
	testDb,
	type TestDb,
} from "./test-db.ts";

export type { ReceivedEvent } from "./start-bot/events.ts";

/** The node preloads the bot and edge run with (no-network.cjs, fast-timers.cjs). */
const PRELOADS = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	"start-bot",
);

const ROOT = path.resolve(PRELOADS, "../..");

export type BotProcess = {
	proc: ChildProcess;
	/** The edge process (src/edge: the token, the shards, the REST policy). */
	edge: ChildProcess;
	/** Everything the edge printed so far. */
	edgeOutput(): string;
	/** The current test expects the edge to refuse requests (otherwise a refusal fails it). */
	allowEdgeRefusals(): void;
	edgeRefusalsAllowed: boolean;
	/** The current test expects the bot to log errors (otherwise an error-level line fails it). */
	allowErrorLogs(): void;
	errorLogsAllowed: boolean;
	configDir: string;
	/** the bot's database (test-db.ts) */
	db: TestDb;
	/** Everything the bot printed so far (stdout + stderr): for diagnostics and privacy checks. */
	output(): string;
	/** Every event the bot's processes and the edge sent so far, in arrival order. */
	events(): readonly ReceivedEvent[];
	/**
	 * Wait for `count` (default 1) events that match, from event index `from` on (default
	 * all of them: `events().length` marks now); resolves with the last one.
	 */
	waitForEvent<E extends TestEvent["event"]>(
		match: EventMatch<E>,
		opts?: WaitOptions,
	): Promise<ReceivedEvent>;
	/**
	 * Divide the timers of 1 s or more the bot sets from now on by `scale` (BotOptions
	 * timerScale); timers already set keep their length.
	 */
	setTimerScale(scale: number): void;
	/** Run a query against the bot's database (read-only use, please). */
	query<T = any>(
		sql: string,
		bindings?: readonly Knex.RawBinding[],
	): Promise<T[]>;
	/**
	 * Send the bot a signal and wait for it to exit; returns the exit code. Unlike stop(),
	 * the database is kept, so tests can read what the bot wrote while shutting down.
	 */
	kill(signal: NodeJS.Signals): Promise<number | null>;
	/**
	 * Stop the bot (SIGTERM) and start a new bot process against the same database and
	 * config, as a deploy or crash restart would (`whileStopped` runs in between); resolves once the new one is ready.
	 * `proc` is the new process afterwards. The fake Discord and the edge keep running.
	 * With `ready: false`, resolves once one bot process is ready instead (for a test whose
	 * shard never gets READY: its process never is).
	 */
	restart(
		whileStopped?: () => Promise<void>,
		opts?: { ready?: boolean },
	): Promise<void>;
	stop(): Promise<void>;
};

/** The extra features a test or the demo can give the bot: their built modules. */
const EXTRA_FEATURES = {
	test: "tests/fixtures/features/index.js",
	uxSamples: "demo/features/ux-samples/index.js",
} as const;
export type ExtraFeatures = keyof typeof EXTRA_FEATURES;

export type BotOptions = {
	/**
	 * The checkout whose build (built/) and migrations to run, e.g. a git worktree of
	 * another commit (the demo's before/after); default this one.
	 */
	root?: string;
	owners?: string[];
	/** Bot users the bot answers anyway (config `testing.users`). */
	testingUsers?: string[];
	/** Divide the bot's timers of 1 s or more by this (see fast-timers.cjs); default 1. */
	timerScale?: number;
	/** Run the bot from this cwd instead of the repo root (production runs it from elsewhere). */
	cwd?: string;
	/**
	 * Features the bot loads beside its own (INTERPUNCT_EXTRA_FEATURES, src/bot/main.ts):
	 * "test", the framework's test features (tests/fixtures/features); "uxSamples", the UX
	 * style guide's samples (demo/features/ux-samples). Applied in this order.
	 */
	extraFeatures?: ExtraFeatures[];
	/** Extra environment for the bot, applied last. Values may use {configDir}. */
	env?: Record<string, string>;
	/**
	 * Configure the bot the way the NixOS module does: settings in a JSON file without
	 * secrets (INTERPUNCT_CONFIG_FILE) and a systemd-style credentials directory
	 * ($CREDENTIALS_DIRECTORY, without a token: only the edge has that).
	 */
	credentials?: boolean;
	/**
	 * Run the bot the production way: the launcher (src/launcher.ts) starting this many bot
	 * processes.
	 */
	botProcesses?: number;
	/** What the fake's GET /gateway/bot recommends (default 1). */
	shards?: number;
	/** Extra environment for the edge. */
	edgeEnv?: Record<string, string>;
	/** Extra settings for the bot's config.json. */
	config?: Record<string, unknown>;
	/** Runs after migrations, before the bot starts (e.g. to seed rows with `query`). */
	beforeStart?: (query: BotProcess["query"]) => Promise<void>;
};

/**
 * Starts the bot behind its edge, against `discord`: a fresh config dir and migrated database,
 * the events socket, the edge, then the bot, and resolves once every bot process is ready.
 */
export async function startBot(
	discord: FakeDiscord,
	opts: BotOptions = {},
): Promise<BotProcess> {
	const root = opts.root ?? ROOT;
	const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-test-"));
	const db = testDb(configDir, "ipbot_test_" + path.basename(configDir));
	// what has started so far, undone in reverse when a later step fails: a failed start
	// leaves no config dir (with its database), events socket or edge behind
	const undo: (() => Promise<void> | void)[] = [
		() => removeConfigDir(configDir, db),
	];
	try {
		writeConfig(configDir, db, opts);
		setTimerScale(configDir, opts.timerScale);
		await migrateTestDb(db, root);
		await opts.beforeStart?.((sql, bindings) =>
			queryTestDb(db, sql, bindings),
		);
		const entry = botEntry(root);
		const events = await listenForEvents(configDir, discord);
		undo.push(() => events.close());
		const edge = await startEdge({
			root,
			configDir,
			discord,
			events,
			env: opts.edgeEnv,
		});
		undo.push(() => edge.stop());
		const { bot, waitUntilReady } = runBot({
			root,
			entry,
			configDir,
			db,
			discord,
			events,
			edge,
			opts,
		});
		// from here bot.stop() undoes everything, the bot too
		undo.length = 0;
		undo.push(() => bot.stop());
		await waitUntilReady(0);
		return bot;
	} catch (e) {
		for (const step of undo.reverse()) await step();
		throw e;
	}
}

/** The file the bot's fast-timers.cjs reads its timer scale from. */
function timerScaleFile(configDir: string): string {
	return path.join(configDir, "timer-scale");
}

function setTimerScale(configDir: string, scale = 1): void {
	fs.writeFileSync(timerScaleFile(configDir), String(scale));
}

/** The bot process's command line: its node flags, preloads and entry. */
function botArgs(o: {
	root: string;
	entry: string;
	opts: BotOptions;
}): string[] {
	return [
		// defence in depth (plans/security.md), as in production; no eval() on Postgres only
		...botFlags(Boolean(PG_URL)),
		"-r",
		path.join(PRELOADS, "no-network.cjs"),
		"-r",
		path.join(PRELOADS, "fast-timers.cjs"),
		o.opts.botProcesses
			? path.join(o.root, "built", "src", "launcher.js")
			: o.entry,
	];
}

/** The bot process's environment. */
function botEnv(o: {
	root: string;
	configDir: string;
	discord: FakeDiscord;
	events: Events;
	edge: Edge;
	opts: BotOptions;
}): NodeJS.ProcessEnv {
	const { opts, configDir } = o;
	return {
		...process.env,
		NODE_ENV: "test",
		// Discord's 50 calls a second would stall any test that sends a burst for most of a
		// second; the fake has no global limit (a test's env can set it back)
		INTERPUNCT_TEST_GLOBAL_REQUESTS_PER_SECOND: "100000",
		INTERPUNCT_CONFIG_DIR: configDir,
		INTERPUNCT_TEST_EVENTS: o.events.socket,
		TEST_EXTERNAL_HTTP: o.discord.baseUrl,
		...(COVERAGE_DIR
			? { NODE_V8_COVERAGE: path.join(configDir, "coverage") }
			: {}),
		TEST_TIMER_SCALE_FILE: timerScaleFile(configDir),
		INTERPUNCT_EDGE_SOCKET_DIR: o.edge.socketDir,
		...(opts.extraFeatures?.length
			? {
					INTERPUNCT_EXTRA_FEATURES: opts.extraFeatures
						.map((f) =>
							path.join(o.root, "built", EXTRA_FEATURES[f]),
						)
						.join(path.delimiter),
				}
			: {}),
		...(opts.botProcesses
			? { INTERPUNCT_BOT_PROCESSES: String(opts.botProcesses) }
			: {}),
		...(opts.credentials
			? {
					INTERPUNCT_CONFIG_FILE: path.join(
						configDir,
						"settings.json",
					),
					CREDENTIALS_DIRECTORY: path.join(configDir, "credentials"),
				}
			: {}),
		...Object.fromEntries(
			Object.entries(opts.env ?? {}).map(([k, v]) => [
				k,
				v.replaceAll("{configDir}", configDir),
			]),
		),
	};
}

/**
 * Starts the bot process. Returns the handle the tests use and the wait for every bot
 * process to be ready, which startBot and restart() do.
 */
function runBot(o: {
	root: string;
	entry: string;
	configDir: string;
	db: TestDb;
	discord: FakeDiscord;
	events: Events;
	edge: Edge;
	opts: BotOptions;
}): { bot: BotProcess; waitUntilReady: (from: number) => Promise<void> } {
	const { opts, events } = o;
	const received = events.received;
	let out = "";
	let exited: number | null | undefined;
	// a build that doesn't report events (a demo's older ref) prints Ready and the sync
	const legacy = !reportsEvents(o.root);
	const spawnBot = (): ChildProcess => {
		const child = spawn(process.execPath, botArgs(o), {
			cwd: opts.cwd ?? o.root,
			env: botEnv(o),
			stdio: ["ignore", "pipe", "pipe"],
		});
		exited = undefined;
		const fromOutput = legacy
			? eventsFromOutput(events, () => child.pid ?? 0, [
					[/^Ready$/m, { event: "ready" }],
					[
						/^(Slash commands up to date!|Not updating slash commands)/m,
						{ event: "slashCommandsSynced", synced: true },
						{ event: "slashIdsRead", count: 0 },
					],
				])
			: undefined;
		const start = out.length;
		const onData = (b: Buffer) => {
			out += b.toString();
			fromOutput?.(out.slice(start));
		};
		child.stdout.on("data", onData);
		child.stderr.on("data", onData);
		child.on("exit", (code) => {
			exited = code;
			for (const l of events.listeners) l();
		});
		return child;
	};
	let proc = spawnBot();
	const stopBot = async (signal: NodeJS.Signals) => {
		if (exited === undefined) {
			const gone = new Promise((r) => proc.once("exit", r));
			proc.kill(signal);
			// writing V8 coverage on exit takes a while
			const t = setTimeout(
				() => proc.kill("SIGKILL"),
				COVERAGE_DIR ? 30_000 : 3000,
			);
			await gone;
			clearTimeout(t);
		}
	};
	const bot: BotProcess = {
		get proc() {
			return proc;
		},
		edge: o.edge.proc,
		configDir: o.configDir,
		db: o.db,
		output: () => out,
		edgeOutput: () => o.edge.output(),
		edgeRefusalsAllowed: false,
		allowEdgeRefusals() {
			bot.edgeRefusalsAllowed = true;
		},
		errorLogsAllowed: false,
		allowErrorLogs() {
			bot.errorLogsAllowed = true;
		},
		events: () => received,
		waitForEvent: (match, waitOpts) =>
			waitForEvent(events, match, waitOpts, {
				exited: () => exited,
				output: () => out,
			}),
		query: (sql, bindings) => queryTestDb(o.db, sql, bindings),
		setTimerScale: (scale) => setTimerScale(o.configDir, scale),
		async kill(signal) {
			if (exited === undefined) {
				const gone = new Promise((r) => proc.once("exit", r));
				proc.kill(signal);
				await gone;
			}
			return exited ?? null;
		},
		async restart(whileStopped, restartOpts) {
			await stopBot("SIGTERM");
			await whileStopped?.();
			const from = received.length;
			proc = spawnBot();
			if (restartOpts?.ready === false)
				await bot.waitForEvent({ event: "ready" }, { from });
			else await waitUntilReady(from);
		},
		async stop() {
			await stopBot("SIGTERM");
			await o.edge.stop();
			await events.close();
			await removeConfigDir(o.configDir, o.db);
		},
	};
	const waitUntilReady = async (from: number) => {
		// every bot process is ready (several behind the launcher)
		await bot.waitForEvent(
			{ event: "ready" },
			{ from, count: opts.botProcesses ?? 1 },
		);
		// slash command registration runs after ready, then every process reads the commands'
		// ids: let them finish, so their REST calls don't land in the first test's window and
		// replies name commands by their mentions (plans/ux-style.md rule 13)
		await bot.waitForEvent({ event: "slashCommandsSynced" }, { from });
		await bot.waitForEvent(
			{ event: "slashIdsRead" },
			{ from, count: opts.botProcesses ?? 1 },
		);
	};
	return { bot, waitUntilReady };
}
