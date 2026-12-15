// The database connection, made on first use.
//
// Production (NixOS module): Postgres over its unix socket (env.pgSocketDir) with peer
// authentication, as the database role named like the bot's Unix user: no password exists
// anywhere. Development and tests: the knexfile in env.configDir, its entry for env.nodeEnv.
// src/env.ts has each variable and its default.

import fs from "fs";
import os from "os";
import path from "path";
import { knex as Knex, type Knex as KnexT } from "knex";
import { logger } from "../observability/log";
import { ownGet } from "../lib/safekeys";
import { env } from "../env";

const log = logger("database");

function knexConfig(): KnexT.Config | undefined {
	const socketDir = env.pgSocketDir;
	if (socketDir) {
		return {
			client: "pg",
			connection: {
				host: socketDir,
				database: env.pgDatabase,
				user: env.pgUser ?? os.userInfo().username,
			},
			// one pool per bot process: 10 processes × 5 stays well under max_connections
			pool: { min: 0, max: 5 },
		};
	}
	let configText: string;
	try {
		configText = fs.readFileSync(
			path.join(
				env.configDir ?? path.join(process.cwd(), "config"),
				"knexfile.json",
			),
			"utf-8",
		);
	} catch {
		log.warn("no knexfile, no database");
		return undefined;
	}
	const configs = JSON.parse(configText) as Record<string, KnexT.Config>;
	return ownGet(configs, env.nodeEnv);
}

/** undefined until the first db(); null when none is configured */
let connection: KnexT | null | undefined;

/** The database. Throws if none is configured (no knexfile, see above). */
export function db(): KnexT {
	if (connection === undefined) {
		const config = knexConfig();
		connection = config ? Knex(config) : null;
	}
	if (!connection) throw new Error("No database configured");
	return connection;
}

/** Whether the connection is Postgres (else SQLite). */
export function isPostgres(knex: KnexT): boolean {
	return (knex.client as KnexT.Client).config.client === "pg";
}
