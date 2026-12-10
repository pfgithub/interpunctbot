// Boots the real bot (built/index.js) as a child process against a FakeDiscord.
//
// Each test file gets its own fake Discord, temp config dir and fresh migrated
// SQLite database. Tests inside a file share one bot process, so give each test
// its own guild (discord.createGuild) instead of resetting state.

import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, expect } from "vitest";
import { FakeDiscord } from "./fake-discord";

const ROOT = path.resolve(__dirname, "../..");
const require_ = createRequire(path.join(ROOT, "package.json"));

export type BotProcess = {
	proc: ChildProcess,
	configDir: string,
	dbPath: string,
	/** Everything the bot printed so far (stdout + stderr). */
	output(): string,
	waitForOutput(re: RegExp, timeout?: number): Promise<void>,
	/** Run a query against the bot's database (read-only use, please). */
	query<T = any>(sql: string, bindings?: unknown[]): Promise<T[]>,
	/**
	 * Send the bot a signal and wait for it to exit; returns the exit code. Unlike stop(),
	 * the database is kept, so tests can read what the bot wrote while shutting down.
	 */
	kill(signal: NodeJS.Signals): Promise<number | null>,
	stop(): Promise<void>,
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
	return { client: "better-sqlite3", connection: { filename: dbPath }, useNullAsDefault: true };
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
	owners?: string[],
	/** Divide the bot's timers of 1 s or more by this (see fast-timers.cjs). */
	timerScale?: number,
	/** Run the bot from this cwd instead of the repo root (production runs it from elsewhere). */
	cwd?: string,
	/** Extra environment for the bot, applied last. Values may use {configDir}. */
	env?: Record<string, string>,
	/**
	 * Configure the bot the way the NixOS module does: settings in a JSON file without
	 * secrets (INTERPUNCT_CONFIG_FILE), the token as a systemd-style credential
	 * ($CREDENTIALS_DIRECTORY/token).
	 */
	credentials?: boolean,
	/** Runs after migrations, before the bot starts (e.g. to seed rows with `query`). */
	beforeStart?: (query: BotProcess["query"]) => Promise<void>,
};

async function queryDb(dbPath: string, sql: string, bindings: unknown[] = []): Promise<any[]> {
	const Knex = require_("knex");
	const knex = Knex(knexConfig(dbPath));
	try {
		const res = await knex.raw(sql, bindings);
		return PG_URL ? res.rows : res;
	} finally {
		await knex.destroy();
	}
}

export async function startBot(discord: FakeDiscord, opts: BotOptions = {}): Promise<BotProcess> {
	const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-test-"));
	const dbPath = PG_URL
		? "ipbot_test_" + path.basename(configDir).replace(/\W/g, "_").toLowerCase()
		: path.join(configDir, "test.db");
	fs.writeFileSync(path.join(configDir, "config.json"), JSON.stringify({
		token: discord.token,
		owners: opts.owners ?? [],
		// non-production builds only sync slash commands when this is set
		slashCommandServer: "0",
		listings: {},
		testing: { users: [] },
	}));
	if (opts.credentials) {
		fs.mkdirSync(path.join(configDir, "credentials"));
		fs.writeFileSync(path.join(configDir, "credentials", "token"), discord.token + "\n");
		fs.writeFileSync(path.join(configDir, "settings.json"), JSON.stringify({
			owners: opts.owners ?? [],
			slashCommandServer: "0",
		}));
		fs.rmSync(path.join(configDir, "config.json"));
	}
	fs.writeFileSync(path.join(configDir, "knexfile.json"), JSON.stringify({
		test: knexConfig(dbPath),
	}));
	await migrate(dbPath);
	await opts.beforeStart?.((sql, bindings) => queryDb(dbPath, sql, bindings));

	const entry = path.join(ROOT, "built", "index.js");
	if (!fs.existsSync(entry)) throw new Error("built/index.js missing: globalSetup should have run tsc");

	let out = "";
	const proc = spawn(process.execPath, [
		"--enable-source-maps",
		// defence in depth (plans/modernization.md, "Security"): no __proto__ accessor
		"--disable-proto=delete",
		"-r", path.join(__dirname, "no-network.cjs"),
		...(opts.timerScale ? ["-r", path.join(__dirname, "fast-timers.cjs")] : []),
		entry,
	], {
		cwd: opts.cwd ?? ROOT,
		env: {
			...process.env,
			NODE_ENV: "test",
			INTERPUNCT_CONFIG_DIR: configDir,
			DISCORD_API_URL: discord.apiUrl,
			TEST_EXTERNAL_HTTP: discord.baseUrl,
			...(opts.timerScale ? { TEST_TIMER_SCALE: String(opts.timerScale) } : {}),
			...(opts.credentials ? {
				INTERPUNCT_CONFIG_FILE: path.join(configDir, "settings.json"),
				CREDENTIALS_DIRECTORY: path.join(configDir, "credentials"),
			} : {}),
			...Object.fromEntries(Object.entries(opts.env ?? {}).map(([k, v]) => [k, v.replaceAll("{configDir}", configDir)])),
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	const listeners = new Set<() => void>();
	const onData = (b: Buffer) => {
		out += b.toString();
		for (const l of listeners) l();
	};
	proc.stdout!.on("data", onData);
	proc.stderr!.on("data", onData);
	let exited: number | null | undefined;
	proc.on("exit", code => {
		exited = code;
		for (const l of listeners) l();
	});

	const bot: BotProcess = {
		proc, configDir, dbPath,
		output: () => out,
		waitForOutput(re, timeout = 20_000) {
			return new Promise((resolve, reject) => {
				const check = () => {
					if (re.test(out)) {
						done();
						resolve();
					} else if (exited !== undefined) {
						done();
						reject(new Error(`bot exited (code ${exited}) before printing ${re}\n--- bot output (tail) ---\n${out.slice(-4000)}`));
					}
				};
				const timer = setTimeout(() => {
					done();
					reject(new Error(`bot did not print ${re} within ${timeout}ms\n--- bot output (tail) ---\n${out.slice(-4000)}`));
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
				const gone = new Promise(r => proc.once("exit", r));
				proc.kill(signal);
				await gone;
			}
			return exited ?? null;
		},
		async stop() {
			if (exited === undefined) {
				const gone = new Promise(r => proc.once("exit", r));
				proc.kill("SIGTERM");
				const t = setTimeout(() => proc.kill("SIGKILL"), 3000);
				await gone;
				clearTimeout(t);
			}
			fs.rmSync(configDir, { recursive: true, force: true });
			if (PG_URL) await pgAdmin(`DROP DATABASE IF EXISTS "${dbPath}" WITH (FORCE)`);
		},
	};

	await bot.waitForOutput(/^Ready$/m);
	// slash command registration runs after Ready; let it finish so its REST calls
	// don't land in the first test's window
	await bot.waitForOutput(/^(Slash commands up to date!|Not updating slash commands)/m);
	return bot;
}

/**
 * Standard setup for a scenario file: one fake Discord + one bot for the file.
 * Fails any test that made the bot call a REST route the fake doesn't implement,
 * and prints the bot's output when a test fails.
 */
/** A JSON column's value: SQLite returns the text, Postgres the parsed value. */
export function dbJson<T = any>(value: unknown): T {
	return (typeof value === "string" ? JSON.parse(value) : value) as T;
}

export function useBot(opts: BotOptions = {}): { discord: FakeDiscord, bot: BotProcess } {
	const ctx = {} as { discord: FakeDiscord, bot: BotProcess };
	let outputMark = 0;

	beforeAll(async () => {
		ctx.discord = await FakeDiscord.start();
		ctx.bot = await startBot(ctx.discord, opts);
		outputMark = ctx.bot.output().length;
	}, 60_000);

	afterEach(ctx_ => {
		const failed = ctx_.task.result?.state === "fail";
		if (failed && ctx.bot) {
			console.log(`--- bot output during "${ctx_.task.name}" ---\n` + ctx.bot.output().slice(outputMark).slice(-6000));
		}
		if (ctx.bot) outputMark = ctx.bot.output().length;
		if (ctx.discord) {
			const unhandled = ctx.discord.unhandled.splice(0);
			const pings = ctx.discord.pings.splice(0);
			const pingsAllowed = ctx.discord.pingsAllowed;
			const interactionErrors = ctx.discord.interactionErrors.splice(0);
			ctx.discord.slowRoutes.clear();
			ctx.discord.pingsAllowed = false;
			expect(unhandled.map(c => `${c.method} ${c.path}`), "bot called REST routes the fake Discord doesn't implement").toEqual([]);
			expect(interactionErrors, "bot sent interaction responses Discord would reject (double ack, too late, or followup before the response)").toEqual([]);
			if (!pingsAllowed) {
				expect(ctx.discord.redact(pings), "bot sent messages that would ping @everyone/@here or a role; call t.discord.allowPings() if intended").toEqual([]);
			}
		}
	});

	afterAll(async () => {
		await ctx.bot?.stop();
		await ctx.discord?.stop();
	});

	return new Proxy(ctx, {
		get(target, key: keyof typeof ctx) {
			if (!target[key]) throw new Error(`useBot(): ${String(key)} is only available inside tests/hooks`);
			return target[key];
		},
	});
}
