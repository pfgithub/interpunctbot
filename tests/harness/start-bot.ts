// Starts the real bot (built/src/bot/main.js) and the edge as child processes against a FakeDiscord,
// with a fresh config dir and migrated database. No vitest here: the scenario tests use it
// through useBot() (bot.ts), and the demo server (demo/) runs it as a plain node script.

import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Knex } from "knex";
import type { FakeDiscord } from "./fake-discord.ts";
import { ownGet } from "../../src/lib/safekeys.ts";
import type { TestEvent } from "../../src/observability/test-events.ts";
import { botFlags, edgeFlags } from "./node-flags.ts";

/** An event from the bot or the edge (src/observability/test-events.ts), with the sending process. */
export type ReceivedEvent = TestEvent & { pid: number };

/** Which events `waitForEvent` waits for: the fields an event must have, or a test. */
type EventMatch<E extends TestEvent["event"]> =
	| ({ event: E } & Partial<Extract<TestEvent, { event: E }>>)
	| ((e: ReceivedEvent) => boolean);

const HARNESS = path.dirname(fileURLToPath(import.meta.url));

const ROOT = path.resolve(HARNESS, "../..");
const require_ = createRequire(path.join(ROOT, "package.json"));

/**
 * `npm run coverage` sets BOT_COVERAGE_DIR: the bot and edge processes then write V8
 * coverage (NODE_V8_COVERAGE) into their config dir, and stop() keeps the part about
 * built/ in BOT_COVERAGE_DIR for tools/coverage-report/report.ts.
 */
const COVERAGE_DIR = process.env.BOT_COVERAGE_DIR
	? path.resolve(ROOT, process.env.BOT_COVERAGE_DIR)
	: undefined;
const BUILT_URL = pathToFileURL(path.join(ROOT, "built")).href + "/";

/** Copy the coverage of built/ from `rawDir` into COVERAGE_DIR (the rest is node_modules and node internals, most of the size). */
function keepBuiltCoverage(rawDir: string, prefix: string): void {
	if (!COVERAGE_DIR || !fs.existsSync(rawDir)) return;
	for (const file of fs.readdirSync(rawDir)) {
		const raw = JSON.parse(
			fs.readFileSync(path.join(rawDir, file), "utf8"),
		) as {
			result: { url: string }[];
			"source-map-cache"?: Record<string, unknown>;
		};
		const result = raw.result.filter((s) => s.url.startsWith(BUILT_URL));
		if (!result.length) continue;
		fs.writeFileSync(
			path.join(COVERAGE_DIR, `${prefix}-${file}`),
			JSON.stringify({ result }),
		);
	}
}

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
	dbPath: string;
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
		opts?: { timeout?: number; from?: number; count?: number },
	): Promise<ReceivedEvent>;
	/** Run a query against the bot's database (read-only use, please). */
	query<T = any>(sql: string, bindings?: unknown[]): Promise<T[]>;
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

/**
 * TEST_PG_URL=postgres://user@127.0.0.1:5432/postgres runs the suite against
 * Postgres (the production dialect) instead of SQLite: each bot gets its own
 * fresh database on that server, dropped again in stop().
 */
const PG_URL = process.env.TEST_PG_URL;

function knexConfig(dbPath: string): object {
	if (PG_URL) {
		const url = new URL(PG_URL);
		url.pathname = "/" + path.basename(dbPath);
		return { client: "pg", connection: url.toString() };
	}
	return {
		client: "better-sqlite3",
		connection: { filename: dbPath },
		useNullAsDefault: true,
	};
}

async function pgAdmin(sql: string): Promise<void> {
	const knex = require_("knex")({ client: "pg", connection: PG_URL });
	try {
		await knex.raw(sql);
	} finally {
		await knex.destroy();
	}
}

async function migrate(dbPath: string, root: string): Promise<void> {
	if (PG_URL) await pgAdmin(`CREATE DATABASE "${path.basename(dbPath)}"`);
	const Knex = require_("knex");
	const knex = Knex(knexConfig(dbPath));
	try {
		// the build's runner: it knows the migrations squashed into the baseline
		const { migrateLatest } = require_(
			path.join(root, "built/src/db/migrations.js"),
		) as typeof import("../../src/db/migrations.ts");
		await migrateLatest(knex, path.join(root, "migrations"));
	} finally {
		await knex.destroy();
	}
}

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
	/** Divide the bot's timers of 1 s or more by this (see fast-timers.cjs). */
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

async function queryDb(
	dbPath: string,
	sql: string,
	bindings: unknown[] = [],
): Promise<any[]> {
	const Knex = require_("knex");
	const knex = Knex(knexConfig(dbPath));
	try {
		const res = await knex.raw(sql, bindings);
		return PG_URL ? res.rows : res;
	} finally {
		await knex.destroy();
	}
}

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
	const dbPath = dbPathIn(configDir);
	// what has started so far, undone in reverse when a later step fails: a failed start
	// leaves no config dir (with its database), events socket or edge behind
	const undo: (() => Promise<void> | void)[] = [
		() => removeConfigDir(configDir, dbPath),
	];
	try {
		writeConfig(configDir, dbPath, opts);
		await migrate(dbPath, root);
		await opts.beforeStart?.((sql, bindings) =>
			queryDb(dbPath, sql, bindings),
		);
		const entry = botEntry(root);
		const events = await listenForEvents(configDir, discord);
		undo.push(() => events.close());
		const edge = await startEdge({
			root,
			configDir,
			discord,
			events,
			opts,
		});
		undo.push(() => edge.stop());
		const { bot, waitUntilReady } = runBot({
			root,
			entry,
			configDir,
			dbPath,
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

/** The bot's database: a file in its config dir, or its own database on TEST_PG_URL. */
function dbPathIn(configDir: string): string {
	return PG_URL
		? "ipbot_test_" +
				path.basename(configDir).replace(/\W/g, "_").toLowerCase()
		: path.join(configDir, "test.db");
}

/** The config dir's files: the bot's settings (config.json, or settings.json and credentials/) and knexfile.json. */
function writeConfig(
	configDir: string,
	dbPath: string,
	opts: BotOptions,
): void {
	// the bot gets no token: only the edge (started below) has it
	fs.writeFileSync(
		path.join(configDir, "config.json"),
		JSON.stringify({
			owners: opts.owners ?? [],
			// non-production builds only sync slash commands when this is set
			syncSlashCommands: true,
			listings: {},
			testing: { users: opts.testingUsers ?? [] },
			...opts.config,
		}),
	);
	if (opts.credentials) {
		fs.mkdirSync(path.join(configDir, "credentials"));
		fs.writeFileSync(
			path.join(configDir, "settings.json"),
			JSON.stringify({
				owners: opts.owners ?? [],
				syncSlashCommands: true,
			}),
		);
		fs.rmSync(path.join(configDir, "config.json"));
	}
	fs.writeFileSync(
		path.join(configDir, "knexfile.json"),
		JSON.stringify({
			test: knexConfig(dbPath),
		}),
	);
}

/** The config dir (after keeping its coverage) and, on Postgres, the bot's database. */
async function removeConfigDir(
	configDir: string,
	dbPath: string,
): Promise<void> {
	keepBuiltCoverage(
		path.join(configDir, "coverage"),
		path.basename(configDir),
	);
	fs.rmSync(configDir, { recursive: true, force: true });
	if (PG_URL)
		await pgAdmin(`DROP DATABASE IF EXISTS "${dbPath}" WITH (FORCE)`);
}

/** The bot's entry point in `root`'s build. */
function botEntry(root: string): string {
	// a demo ref older than src/bot/main.ts has its entry at built/index.js
	const entry = [
		path.join(root, "built", "src", "bot", "main.js"),
		path.join(root, "built", "index.js"),
	].find((f) => fs.existsSync(f));
	if (!entry)
		throw new Error(
			"built/src/bot/main.js missing: globalSetup should have run tsc",
		);
	return entry;
}

/** What the bot and the edge report (src/observability/test-events.ts), as they report it. */
type Events = {
	socket: string;
	received: ReceivedEvent[];
	/** called after each batch of events and when the bot exits */
	listeners: Set<() => void>;
	close(): Promise<void>;
};

/**
 * The socket each bot and edge process connects to and writes its events to, as JSON
 * lines. A message the bot reports handled is passed on to the fake (discord.barrier).
 */
async function listenForEvents(
	configDir: string,
	discord: FakeDiscord,
): Promise<Events> {
	const socket = path.join(configDir, "events.sock");
	const received: ReceivedEvent[] = [];
	const listeners = new Set<() => void>();
	const server = net.createServer((conn) => {
		let buffered = "";
		conn.on("data", (chunk) => {
			buffered += chunk.toString();
			for (
				let nl = buffered.indexOf("\n");
				nl >= 0;
				nl = buffered.indexOf("\n")
			) {
				const e = JSON.parse(buffered.slice(0, nl)) as ReceivedEvent;
				buffered = buffered.slice(nl + 1);
				received.push(e);
				if (e.event === "messageHandled")
					discord.messageHandled(e.channel, e.message);
			}
			for (const l of listeners) l();
		});
		// a process that exits mid-line: its partial event is dropped
		conn.on("error", () => {});
	});
	await new Promise<void>((resolve) => server.listen(socket, resolve));
	return {
		socket,
		received,
		listeners,
		close: () => new Promise((resolve) => server.close(() => resolve())),
	};
}

/** The running edge: its process, what it printed, and how to stop it. */
type Edge = {
	proc: ChildProcess;
	socketDir: string;
	output(): string;
	stop(): Promise<void>;
};

/**
 * The edge, in front of the bot as in production: it has the token (its own credentials
 * directory), runs the gateway shards against the fake and proxies the bot's REST calls.
 * Resolves once it listens for the bot.
 */
async function startEdge(o: {
	root: string;
	configDir: string;
	discord: FakeDiscord;
	events: Events;
	opts: BotOptions;
}): Promise<Edge> {
	let out = "";
	const socketDir = path.join(o.configDir, "edge");
	const creds = path.join(o.configDir, "edge-credentials");
	fs.mkdirSync(creds);
	fs.writeFileSync(path.join(creds, "token"), o.discord.token + "\n");
	const proc = spawn(
		process.execPath,
		[
			...edgeFlags,
			"-r",
			path.join(HARNESS, "no-network.cjs"),
			path.join(o.root, "built", "src", "edge", "main.js"),
		],
		{
			cwd: o.root,
			env: {
				...process.env,
				CREDENTIALS_DIRECTORY: creds,
				DISCORD_API_URL: o.discord.apiUrl,
				INTERPUNCT_EDGE_SOCKET_DIR: socketDir,
				INTERPUNCT_TEST_EVENTS: o.events.socket,
				...(COVERAGE_DIR
					? { NODE_V8_COVERAGE: path.join(o.configDir, "coverage") }
					: {}),
				...o.opts.edgeEnv,
			},
			stdio: ["ignore", "pipe", "pipe"],
		},
	);
	const onData = (b: Buffer) => {
		out += b.toString();
	};
	proc.stdout.on("data", onData);
	proc.stderr.on("data", onData);
	const stop = async () => {
		if (proc.exitCode == null && proc.signalCode == null) {
			const gone = new Promise((r) => proc.once("exit", r));
			proc.kill("SIGTERM");
			await gone;
		}
	};
	await new Promise<void>((resolve, reject) => {
		const listening = () => {
			if (!o.events.received.some((e) => e.event === "edgeListening"))
				return;
			o.events.listeners.delete(listening);
			resolve();
		};
		o.events.listeners.add(listening);
		proc.once("exit", (code) => {
			o.events.listeners.delete(listening);
			reject(new Error(`edge exited (code ${code})\n${out}`));
		});
	});
	return { proc, socketDir, output: () => out, stop };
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
		path.join(HARNESS, "no-network.cjs"),
		...(o.opts.timerScale
			? ["-r", path.join(HARNESS, "fast-timers.cjs")]
			: []),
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
		INTERPUNCT_CONFIG_DIR: configDir,
		INTERPUNCT_TEST_EVENTS: o.events.socket,
		TEST_EXTERNAL_HTTP: o.discord.baseUrl,
		...(COVERAGE_DIR
			? { NODE_V8_COVERAGE: path.join(configDir, "coverage") }
			: {}),
		...(opts.timerScale
			? { TEST_TIMER_SCALE: String(opts.timerScale) }
			: {}),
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
	dbPath: string;
	discord: FakeDiscord;
	events: Events;
	edge: Edge;
	opts: BotOptions;
}): { bot: BotProcess; waitUntilReady: (from: number) => Promise<void> } {
	const { opts, events } = o;
	const received = events.received;
	let out = "";
	let exited: number | null | undefined;
	const spawnBot = (): ChildProcess => {
		const child = spawn(process.execPath, botArgs(o), {
			cwd: opts.cwd ?? o.root,
			env: botEnv(o),
			stdio: ["ignore", "pipe", "pipe"],
		});
		exited = undefined;
		const onData = (b: Buffer) => {
			out += b.toString();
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
		dbPath: o.dbPath,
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
		waitForEvent(match, waitOpts = {}) {
			const { timeout = 20_000, from = 0, count = 1 } = waitOpts;
			const matches =
				typeof match === "function"
					? match
					: (e: ReceivedEvent) =>
							Object.entries(match).every(
								([k, v]) =>
									JSON.stringify(
										ownGet(e as Record<string, unknown>, k),
									) === JSON.stringify(v),
							);
			const describe =
				typeof match === "function"
					? "a matching event"
					: JSON.stringify(match);
			return new Promise((resolve, reject) => {
				const check = () => {
					const found = received.slice(from).filter(matches);
					if (found.length >= count) {
						done();
						resolve(found[count - 1]!);
					} else if (exited !== undefined) {
						done();
						reject(
							new Error(
								`bot exited (code ${exited}) before sending ${describe}\n--- bot output (tail) ---\n${out.slice(-4000)}`,
							),
						);
					}
				};
				const timer = setTimeout(() => {
					done();
					reject(
						new Error(
							`bot did not send ${count}× ${describe} within ${timeout}ms\n--- bot output (tail) ---\n${out.slice(-4000)}`,
						),
					);
				}, timeout);
				const done = () => {
					clearTimeout(timer);
					events.listeners.delete(check);
				};
				events.listeners.add(check);
				check();
			});
		},
		query: (sql, bindings) => queryDb(o.dbPath, sql, bindings),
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
			await removeConfigDir(o.configDir, o.dbPath);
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

/**
 * A port for a server the bot or edge starts on a fixed port, free now. It is below the
 * kernel's ephemeral range, which `listen(0)` (every fake Discord) and outgoing connections
 * draw from, so nothing else in the test run can take it before the bot binds it (a port the
 * kernel picks and releases goes back to that range and is soon handed out again). Each
 * vitest worker has its own block of ports, and each call takes the next one.
 */
export async function freePort(): Promise<number> {
	if (portBlockStart === undefined) return kernelPickedPort();
	for (let tries = 0; tries < PORT_BLOCK; tries++) {
		const port = portBlockStart + (nextPort++ % PORT_BLOCK);
		if (await canListen(port)) return port;
	}
	throw new Error("freePort: no free port in this worker's block");
}

const PORT_BLOCK = 200;
const LOWEST_PORT = 10_000;
const portBlockStart = (() => {
	let ephemeralLow = 32768; // Linux's default
	try {
		ephemeralLow = Number(
			fs
				.readFileSync("/proc/sys/net/ipv4/ip_local_port_range", "utf8")
				.split(/\s+/)[0],
		);
	} catch {
		// not Linux: keep the default
	}
	const blocks = Math.floor((ephemeralLow - LOWEST_PORT) / PORT_BLOCK);
	// unreadable, or no room below the range: let the kernel pick (freePort's fallback)
	if (!(blocks >= 1)) return undefined;
	// The workers of one run share a parent (the vitest process) and have distinct pool ids,
	// so they get distinct blocks; the parent's pid moves separate runs on one machine apart.
	const slot = process.ppid * 7 + Number(process.env.VITEST_POOL_ID ?? 0);
	return LOWEST_PORT + (slot % blocks) * PORT_BLOCK;
})();
let nextPort = 0;

/** A port the kernel picks from the ephemeral range, free now (it can be reused soon). */
async function kernelPickedPort(): Promise<number> {
	const srv = net.createServer();
	await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
	const port = (srv.address() as net.AddressInfo).port;
	await new Promise((r) => srv.close(r));
	return port;
}

function canListen(port: number): Promise<boolean> {
	const srv = net.createServer();
	return new Promise((resolve) => {
		srv.once("error", () => resolve(false));
		srv.listen(port, "127.0.0.1", () => srv.close(() => resolve(true)));
	});
}

/**
 * A connection pool to the bot's database, for a test that needs more than `query` (e.g. a
 * transaction held open while the bot works). The caller destroys it.
 */
export function openDb(bot: BotProcess): Knex {
	return require_("knex")(knexConfig(bot.dbPath));
}

/** A JSON column's value: SQLite returns the text, Postgres the parsed value. */
export function dbJson<T = any>(value: unknown): T {
	return (typeof value === "string" ? JSON.parse(value) : value) as T;
}
