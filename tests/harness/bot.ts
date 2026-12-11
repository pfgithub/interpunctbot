// Boots the real bot (built/index.js) as a child process against a FakeDiscord.
//
// Each test file gets its own fake Discord, temp config dir and fresh migrated
// SQLite database. Tests inside a file share one bot process, so give each test
// its own guild (discord.createGuild) instead of resetting state.

import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Knex } from "knex";
import { afterAll, afterEach, beforeAll, expect } from "vitest";
import { FakeDiscord } from "./fake-discord";

const ROOT = path.resolve(__dirname, "../..");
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
	configDir: string;
	dbPath: string;
	/** Everything the bot printed so far (stdout + stderr). */
	output(): string;
	/** Wait until the output (from character `from` on, default all of it) matches. */
	waitForOutput(re: RegExp, timeout?: number, from?: number): Promise<void>;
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
	 */
	restart(whileStopped?: () => Promise<void>): Promise<void>;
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

async function migrate(dbPath: string): Promise<void> {
	if (PG_URL) await pgAdmin(`CREATE DATABASE "${path.basename(dbPath)}"`);
	const Knex = require_("knex");
	const knex = Knex(knexConfig(dbPath));
	try {
		await knex.migrate.latest({ directory: path.join(ROOT, "migrations") });
	} finally {
		await knex.destroy();
	}
}

export type BotOptions = {
	owners?: string[];
	/** Bot users the bot answers anyway (config `testing.users`). */
	testingUsers?: string[];
	/** Divide the bot's timers of 1 s or more by this (see fast-timers.cjs). */
	timerScale?: number;
	/** Run the bot from this cwd instead of the repo root (production runs it from elsewhere). */
	cwd?: string;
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

export async function startBot(
	discord: FakeDiscord,
	opts: BotOptions = {},
): Promise<BotProcess> {
	const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-test-"));
	const dbPath = PG_URL
		? "ipbot_test_" +
			path.basename(configDir).replace(/\W/g, "_").toLowerCase()
		: path.join(configDir, "test.db");
	// the bot gets no token: only the edge (started below) has it
	fs.writeFileSync(
		path.join(configDir, "config.json"),
		JSON.stringify({
			owners: opts.owners ?? [],
			// non-production builds only sync slash commands when this is set
			slashCommandServer: "0",
			listings: {},
			testing: { users: opts.testingUsers ?? [] },
		}),
	);
	if (opts.credentials) {
		fs.mkdirSync(path.join(configDir, "credentials"));
		fs.writeFileSync(
			path.join(configDir, "settings.json"),
			JSON.stringify({
				owners: opts.owners ?? [],
				slashCommandServer: "0",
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
	await migrate(dbPath);
	await opts.beforeStart?.((sql, bindings) => queryDb(dbPath, sql, bindings));

	const entry = path.join(ROOT, "built", "index.js");
	if (!fs.existsSync(entry))
		throw new Error(
			"built/index.js missing: globalSetup should have run tsc",
		);

	// The edge, in front of the bot as in production: it has the token (its own credentials
	// directory), runs the gateway shards against the fake and proxies the bot's REST calls.
	let edgeOut = "";
	const edgeSocketDir = path.join(configDir, "edge");
	const edge: ChildProcess = await (async () => {
		const edgeCreds = path.join(configDir, "edge-credentials");
		fs.mkdirSync(edgeCreds);
		fs.writeFileSync(path.join(edgeCreds, "token"), discord.token + "\n");
		const edgeProc = spawn(
			process.execPath,
			[
				"--enable-source-maps",
				"--disable-proto=delete",
				// as in production (nix/module.nix): no eval in the process with the token
				"--disallow-code-generation-from-strings",
				"-r",
				path.join(__dirname, "no-network.cjs"),
				path.join(ROOT, "built", "src", "edge", "main.js"),
			],
			{
				cwd: ROOT,
				env: {
					...process.env,
					CREDENTIALS_DIRECTORY: edgeCreds,
					DISCORD_API_URL: discord.apiUrl,
					INTERPUNCT_EDGE_SOCKET_DIR: edgeSocketDir,
					...(COVERAGE_DIR
						? { NODE_V8_COVERAGE: path.join(configDir, "coverage") }
						: {}),
					...opts.edgeEnv,
				},
				stdio: ["ignore", "pipe", "pipe"],
			},
		);
		await new Promise<void>((resolve, reject) => {
			const onData = (b: Buffer) => {
				edgeOut += b.toString();
				if (/REST proxy listening/.test(edgeOut)) resolve();
			};
			edgeProc.stdout.on("data", onData);
			edgeProc.stderr.on("data", onData);
			edgeProc.once("exit", (code) =>
				reject(new Error(`edge exited (code ${code})\n${edgeOut}`)),
			);
		});
		return edgeProc;
	})();

	let out = "";
	const listeners = new Set<() => void>();
	let exited: number | null | undefined;
	const spawnBot = (): ChildProcess => {
		const child = spawn(
			process.execPath,
			[
				"--enable-source-maps",
				// defence in depth (plans/modernization.md, "Security"): no __proto__ accessor,
				// and on Postgres (production's database) no eval()/new Function(), like the
				// bot processes (src/launcher.ts). better-sqlite3, the default test database,
				// builds its row objects with Function(), so the SQLite runs can't use the flag.
				"--disable-proto=delete",
				...(PG_URL ? ["--disallow-code-generation-from-strings"] : []),
				"-r",
				path.join(__dirname, "no-network.cjs"),
				...(opts.timerScale
					? ["-r", path.join(__dirname, "fast-timers.cjs")]
					: []),
				opts.botProcesses
					? path.join(ROOT, "built", "src", "launcher.js")
					: entry,
			],
			{
				cwd: opts.cwd ?? ROOT,
				env: {
					...process.env,
					NODE_ENV: "test",
					INTERPUNCT_CONFIG_DIR: configDir,
					TEST_EXTERNAL_HTTP: discord.baseUrl,
					...(COVERAGE_DIR
						? { NODE_V8_COVERAGE: path.join(configDir, "coverage") }
						: {}),
					...(opts.timerScale
						? { TEST_TIMER_SCALE: String(opts.timerScale) }
						: {}),
					INTERPUNCT_EDGE_SOCKET_DIR: edgeSocketDir,
					...(opts.botProcesses
						? {
								INTERPUNCT_BOT_PROCESSES: String(
									opts.botProcesses,
								),
							}
						: {}),
					...(opts.credentials
						? {
								INTERPUNCT_CONFIG_FILE: path.join(
									configDir,
									"settings.json",
								),
								CREDENTIALS_DIRECTORY: path.join(
									configDir,
									"credentials",
								),
							}
						: {}),
					...Object.fromEntries(
						Object.entries(opts.env ?? {}).map(([k, v]) => [
							k,
							v.replaceAll("{configDir}", configDir),
						]),
					),
				},
				stdio: ["ignore", "pipe", "pipe"],
			},
		);
		exited = undefined;
		const onData = (b: Buffer) => {
			out += b.toString();
			for (const l of listeners) l();
		};
		child.stdout.on("data", onData);
		child.stderr.on("data", onData);
		child.on("exit", (code) => {
			exited = code;
			for (const l of listeners) l();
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
	const waitUntilReady = async (from: number) => {
		// every bot process prints Ready (several behind the launcher)
		await bot.waitForOutput(
			new RegExp(`(^Ready$[\\s\\S]*){${opts.botProcesses ?? 1}}`, "m"),
			20_000,
			from,
		);
		// slash command registration runs after Ready; let it finish so its REST calls
		// don't land in the first test's window
		await bot.waitForOutput(
			/^(Slash commands up to date!|Not updating slash commands)/m,
			20_000,
			from,
		);
	};

	const stopEdge = async () => {
		if (edge.exitCode == null && edge.signalCode == null) {
			const gone = new Promise((r) => edge.once("exit", r));
			edge.kill("SIGTERM");
			await gone;
		}
	};
	const bot: BotProcess = {
		get proc() {
			return proc;
		},
		edge,
		configDir,
		dbPath,
		output: () => out,
		edgeOutput: () => edgeOut,
		edgeRefusalsAllowed: false,
		allowEdgeRefusals() {
			bot.edgeRefusalsAllowed = true;
		},
		waitForOutput(re, timeout = 20_000, from = 0) {
			return new Promise((resolve, reject) => {
				const check = () => {
					if (re.test(out.slice(from))) {
						done();
						resolve();
					} else if (exited !== undefined) {
						done();
						reject(
							new Error(
								`bot exited (code ${exited}) before printing ${re}\n--- bot output (tail) ---\n${out.slice(-4000)}`,
							),
						);
					}
				};
				const timer = setTimeout(() => {
					done();
					reject(
						new Error(
							`bot did not print ${re} within ${timeout}ms\n--- bot output (tail) ---\n${out.slice(-4000)}`,
						),
					);
				}, timeout);
				const done = () => {
					clearTimeout(timer);
					listeners.delete(check);
				};
				listeners.add(check);
				check();
			});
		},
		query: (sql, bindings) => queryDb(dbPath, sql, bindings),
		async kill(signal) {
			if (exited === undefined) {
				const gone = new Promise((r) => proc.once("exit", r));
				proc.kill(signal);
				await gone;
			}
			return exited ?? null;
		},
		async restart(whileStopped) {
			await stopBot("SIGTERM");
			await whileStopped?.();
			const from = out.length;
			proc = spawnBot();
			await waitUntilReady(from);
		},
		async stop() {
			await stopBot("SIGTERM");
			await stopEdge();
			keepBuiltCoverage(
				path.join(configDir, "coverage"),
				path.basename(configDir),
			);
			fs.rmSync(configDir, { recursive: true, force: true });
			if (PG_URL)
				await pgAdmin(
					`DROP DATABASE IF EXISTS "${dbPath}" WITH (FORCE)`,
				);
		},
	};

	await waitUntilReady(0);
	return bot;
}

/**
 * A port nothing listens on now, for a server the bot or edge starts on a fixed port. The
 * kernel picks it, so it doesn't collide with the ports other tests' servers and connections
 * hold (a random port in the ephemeral range could).
 */
export async function freePort(): Promise<number> {
	const srv = net.createServer();
	await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
	const port = (srv.address() as net.AddressInfo).port;
	await new Promise((r) => srv.close(r));
	return port;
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

/**
 * Standard setup for a scenario file: one fake Discord + one bot for the file.
 * Fails any test that made the bot call a REST route the fake doesn't implement,
 * and prints the bot's output when a test fails.
 */
export function useBot(opts: BotOptions = {}): {
	discord: FakeDiscord;
	bot: BotProcess;
} {
	const ctx = {} as { discord: FakeDiscord; bot: BotProcess };
	let outputMark = 0;
	let edgeMark = 0;

	beforeAll(async () => {
		ctx.discord = await FakeDiscord.start();
		if (opts.shards) ctx.discord.recommendedShards = opts.shards;
		ctx.bot = await startBot(ctx.discord, opts);
		outputMark = ctx.bot.output().length;
	}, 60_000);

	afterEach((ctx_) => {
		const failed = ctx_.task.result?.state === "fail";
		if (failed && ctx.bot) {
			console.log(
				`--- bot output during "${ctx_.task.name}" ---\n` +
					ctx.bot.output().slice(outputMark).slice(-6000),
			);
			if (ctx.bot.edge)
				console.log(
					"--- edge output (tail) ---\n" +
						ctx.bot
							.edgeOutput()
							.slice(process.env.TEST_EDGE_FULL ? 0 : -3000),
				);
		}
		if (ctx.bot) {
			const output = ctx.bot.output();
			const assertions = output
				.slice(outputMark)
				.split("\n")
				.filter((l) => l.includes("assertion failed"));
			outputMark = output.length;
			// test-only checks in the bot (e.g. src/collectors.ts)
			expect(assertions, "the bot failed an assertion").toEqual([]);
		}
		if (ctx.bot?.edge) {
			const refused = ctx.bot
				.edgeOutput()
				.slice(edgeMark)
				.split("\n")
				.filter((l) => l.startsWith("edge: refused"));
			edgeMark = ctx.bot.edgeOutput().length;
			const allowed = ctx.bot.edgeRefusalsAllowed;
			ctx.bot.edgeRefusalsAllowed = false;
			if (!allowed)
				expect(
					refused,
					"the edge refused requests; call t.bot.allowEdgeRefusals() if intended",
				).toEqual([]);
		}
		if (ctx.discord) {
			const unhandled = ctx.discord.unhandled.splice(0);
			const pings = ctx.discord.pings.splice(0);
			const pingsAllowed = ctx.discord.pingsAllowed;
			const interactionErrors = ctx.discord.interactionErrors.splice(0);
			ctx.discord.slowRoutes.clear();
			ctx.discord.slowResponses.clear();
			ctx.discord.pingsAllowed = false;
			expect(
				unhandled.map((c) => `${c.method} ${c.path}`),
				"bot called REST routes the fake Discord doesn't implement",
			).toEqual([]);
			expect(
				interactionErrors,
				"bot sent interaction responses Discord would reject (double ack, too late, or followup before the response)",
			).toEqual([]);
			if (!pingsAllowed) {
				expect(
					ctx.discord.redact(pings),
					"bot sent messages that would ping @everyone/@here or a role; call t.discord.allowPings() if intended",
				).toEqual([]);
			}
		}
	});

	afterAll(async () => {
		await ctx.bot?.stop();
		await ctx.discord?.stop();
	});

	return new Proxy(ctx, {
		get(target, key: keyof typeof ctx) {
			if (!target[key])
				throw new Error(
					`useBot(): ${String(key)} is only available inside tests/hooks`,
				);
			return target[key];
		},
	});
}
