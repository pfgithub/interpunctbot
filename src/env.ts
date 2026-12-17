// Every environment variable the bot processes, the launcher and the edge read: its name,
// what it does, its type and its default. Other modules read them from here, never from
// process.env (eslint: no-restricted-properties). Each is read when it is asked for, so a
// test that sets one before calling the code sees it.
//
// Settings that aren't environment variables (owners, the testing users, …) are the config
// file's (src/config.ts); secrets are files in $CREDENTIALS_DIRECTORY.

import path from "node:path";
import { ownGet } from "./lib/safekeys";

/** A variable's raw value. */
function raw(name: string): string | undefined {
	return ownGet(process.env, name);
}

/** A variable's text; unset and empty are the same. */
function text(name: string): string | undefined {
	return raw(name) || undefined;
}

/** A number; unset, empty or not a number is undefined. */
function number(name: string): number | undefined {
	const v = text(name);
	if (v === undefined) return undefined;
	const n = Number(v);
	return Number.isFinite(n) ? n : undefined;
}

/** A count: a whole number of at least 1; anything else is undefined. */
function count(name: string): number | undefined {
	const n = number(name);
	return n !== undefined && Number.isSafeInteger(n) && n >= 1 ? n : undefined;
}

/** A port: a number other than 0; unset, empty, 0 or not a number is undefined. */
function port(name: string): number | undefined {
	return number(name) || undefined;
}

/** On when set to anything (not empty). */
function set(name: string): boolean {
	return text(name) !== undefined;
}

/** Reads a variable and removes it from the environment (secrets, systemd's socket hand-off). */
function take(name: string): string | undefined {
	const v = raw(name);
	delete process.env[name];
	return v;
}

export const env = {
	// ---- the kind of run

	/**
	 * NODE_ENV: "production" (the NixOS module), "test" (the test harness) or anything else
	 * (development; unset is "development"). Also picks the knexfile entry in development.
	 */
	get nodeEnv(): string {
		return text("NODE_ENV") ?? "development";
	},
	get production(): boolean {
		return this.nodeEnv === "production";
	},
	get test(): boolean {
		return this.nodeEnv === "test";
	},

	// ---- files and directories

	/** INTERPUNCT_APP_ROOT: the app's files (package.json, migrations/, …). Default: found from the code's location. */
	get appRoot(): string | undefined {
		return text("INTERPUNCT_APP_ROOT");
	},
	/** INTERPUNCT_STATE_DIR: where the bot writes (.restarting, heartbeat/). Default: the cwd. */
	get stateDir(): string | undefined {
		return text("INTERPUNCT_STATE_DIR");
	},
	/** INTERPUNCT_CONFIG_FILE: the config file (production). Default: $INTERPUNCT_CONFIG_DIR/config.json. */
	get configFile(): string | undefined {
		return text("INTERPUNCT_CONFIG_FILE");
	},
	/** INTERPUNCT_CONFIG_DIR: config.json and knexfile.json (development, tests). Default: ./config. */
	get configDir(): string | undefined {
		return text("INTERPUNCT_CONFIG_DIR");
	},
	/** CREDENTIALS_DIRECTORY: systemd's directory of credentials (the token, listing tokens). */
	get credentialsDirectory(): string | undefined {
		return text("CREDENTIALS_DIRECTORY");
	},

	// ---- the database (production: Postgres over a unix socket, peer authentication)

	/** INTERPUNCT_PG_SOCKET_DIR: Postgres's socket directory; unset uses the knexfile. */
	get pgSocketDir(): string | undefined {
		return text("INTERPUNCT_PG_SOCKET_DIR");
	},
	/** INTERPUNCT_PG_DATABASE: the database. Default: interpunct. */
	get pgDatabase(): string {
		return text("INTERPUNCT_PG_DATABASE") ?? "interpunct";
	},
	/** INTERPUNCT_PG_USER: the role. Default: the Unix user. */
	get pgUser(): string | undefined {
		return text("INTERPUNCT_PG_USER");
	},

	// ---- processes and the edge

	/** INTERPUNCT_EDGE_SOCKET_DIR: the edge's unix sockets (rest.sock, gateway.sock). Required by the launcher. */
	get edgeSocketDir(): string | undefined {
		return text("INTERPUNCT_EDGE_SOCKET_DIR");
	},
	/** INTERPUNCT_BOT_PROCESSES: how many bot processes the launcher starts. Default: 1. */
	get botProcesses(): number {
		return count("INTERPUNCT_BOT_PROCESSES") ?? 1;
	},
	/**
	 * INTERPUNCT_BOT_PROCESS: "index/count", set by the launcher for each bot process;
	 * undefined when unset or malformed (no processes, or an index past the count).
	 */
	get botProcess(): { index: number; count: number } | undefined {
		const m = /^(\d+)\/(\d+)$/.exec(text("INTERPUNCT_BOT_PROCESS") ?? "");
		if (!m) return undefined;
		const [index, processes] = [Number(m[1]), Number(m[2])];
		return index < processes ? { index, count: processes } : undefined;
	},
	/** INTERPUNCT_TOTAL_SHARDS: the edge's shard count. Default (and for 0): Discord's recommendation. */
	get totalShards(): number | undefined {
		return count("INTERPUNCT_TOTAL_SHARDS");
	},
	/** INTERPUNCT_EDGE_MENTION_CAP: pinging messages per channel per hour. Default: the policy's (60). */
	get edgeMentionCap(): number | undefined {
		return number("INTERPUNCT_EDGE_MENTION_CAP");
	},
	/** DISCORD_API_URL: Discord's API (the tests' fake Discord). Default: https://discord.com/api. */
	get discordApiUrl(): string {
		return text("DISCORD_API_URL") ?? "https://discord.com/api";
	},
	/** DISCORD_TOKEN: the bot token in development (production: a credential). Removed once read. */
	takeDiscordToken(): string | undefined {
		return take("DISCORD_TOKEN");
	},
	/**
	 * systemd's socket activation (LISTEN_FDS, LISTEN_PID, LISTEN_FDNAMES): the names of the
	 * sockets it passed this process, in order from fd 3; undefined if none were passed to
	 * this process. Removed once read, so child processes don't take them.
	 */
	takeListenFds(pid: number): string[] | undefined {
		const fds = take("LISTEN_FDS");
		const forPid = take("LISTEN_PID");
		const names = (take("LISTEN_FDNAMES") ?? "").split(":");
		if (!fds || forPid !== String(pid)) return undefined;
		return Array.from({ length: +fds }, (_, i) => names[i] ?? String(i));
	},

	// ---- observability

	/** INTERPUNCT_METRICS_PORT: the first bot process's Prometheus port (the others count up). Unset or 0: no metrics server. */
	get metricsPort(): number | undefined {
		return port("INTERPUNCT_METRICS_PORT");
	},
	/** INTERPUNCT_METRICS_HOST: the metrics servers' address. Default: 127.0.0.1. */
	get metricsHost(): string {
		return text("INTERPUNCT_METRICS_HOST") ?? "127.0.0.1";
	},
	/** INTERPUNCT_EDGE_METRICS_PORT: the edge's Prometheus port. Unset or 0: none. */
	get edgeMetricsPort(): number | undefined {
		return port("INTERPUNCT_EDGE_METRICS_PORT");
	},
	/** INTERPUNCT_STATS_SECONDS: how often the database size gauges update. Default: the code's. */
	get statsSeconds(): number | undefined {
		return number("INTERPUNCT_STATS_SECONDS");
	},
	/** INTERPUNCT_USAGE_FLUSH_SECONDS: how often usage counts are written. Default: the code's. */
	get usageFlushSeconds(): number | undefined {
		return number("INTERPUNCT_USAGE_FLUSH_SECONDS");
	},
	/** INTERPUNCT_DEBUG: any value logs debug lines. */
	get debug(): boolean {
		return set("INTERPUNCT_DEBUG");
	},
	/** INTERPUNCT_EDGE_DEBUG: any value logs each REST call the edge proxies. */
	get edgeDebug(): boolean {
		return set("INTERPUNCT_EDGE_DEBUG");
	},
	/** INTERPUNCT_HEARTBEAT: any value writes heartbeat files (the NixOS module's watchdog). */
	get heartbeat(): boolean {
		return set("INTERPUNCT_HEARTBEAT");
	},

	// ---- extra features (tests, the demo, a testing bot)

	/**
	 * INTERPUNCT_EXTRA_FEATURES (NODE_ENV=test only): built modules, separated like PATH, each
	 * exporting `extendFeatures` (src/bot/main.ts). Empty when unset.
	 */
	get extraFeatures(): string[] {
		return (text("INTERPUNCT_EXTRA_FEATURES") ?? "")
			.split(path.delimiter)
			.filter((file) => file !== "");
	},
	/**
	 * INTERPUNCT_TEST_EVENTS: a socket the test harness listens on for what the bot and the
	 * edge finished doing (src/observability/test-events.ts). Unset outside the tests.
	 */
	get testEventsSocket(): string | undefined {
		return text("INTERPUNCT_TEST_EVENTS");
	},
	/**
	 * INTERPUNCT_TEST_RANDOM_SEED (NODE_ENV=test only): ctx.random gives seeded numbers, each
	 * server's from the start of the seed's sequence, so a recorded example of a random
	 * answer (demo/flows/examples/) is the same on every run. Unset: Math.random.
	 */
	get testRandomSeed(): number | undefined {
		return this.test ? number("INTERPUNCT_TEST_RANDOM_SEED") : undefined;
	},
	/**
	 * INTERPUNCT_TEST_PSEUDO_LOCALE (NODE_ENV=test only): every locale is the tests'
	 * pseudo-locale, each text of the catalog in ⟦ ⟧ (src/bot/catalogs.ts), so a test can
	 * find words that don't come from a catalog. Off when unset.
	 */
	get testPseudoLocale(): boolean {
		return this.test && set("INTERPUNCT_TEST_PSEUDO_LOCALE");
	},
	/**
	 * INTERPUNCT_TEST_IDENTIFY_INTERVAL_MS (NODE_ENV=test only): the time the edge leaves
	 * between two identifies of a bucket, so a test's restarts don't wait Discord's 5 s
	 * against the fake. Default: 5 s.
	 */
	get testIdentifyIntervalMs(): number | undefined {
		return this.test
			? number("INTERPUNCT_TEST_IDENTIFY_INTERVAL_MS")
			: undefined;
	},
	/**
	 * INTERPUNCT_TEST_GLOBAL_REQUESTS_PER_SECOND (NODE_ENV=test only): the bot's REST calls a
	 * second, in place of Discord's global limit (the test harness lifts it: the fake has
	 * none). Default: 50, shared among the bot processes.
	 */
	get testGlobalRequestsPerSecond(): number | undefined {
		return this.test
			? number("INTERPUNCT_TEST_GLOBAL_REQUESTS_PER_SECOND")
			: undefined;
	},
	/**
	 * STRINGS_RECORD_DIR (NODE_ENV=test only): where `npm run strings:record` records what
	 * the bot sends; the bot writes there the tree of each text it sends
	 * (src/transport/text-trees.ts). Off when unset.
	 */
	get stringsRecordDir(): string | undefined {
		return this.test ? text("STRINGS_RECORD_DIR") : undefined;
	},
};
