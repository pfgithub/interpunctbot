// Database connection.
//
// Production (NixOS module): INTERPUNCT_PG_SOCKET_DIR is set (e.g. /run/postgresql) and the
// bot connects to Postgres over the unix socket with peer authentication, as the database
// role named like its Unix user. No password exists anywhere.
//   INTERPUNCT_PG_SOCKET_DIR  socket directory
//   INTERPUNCT_PG_DATABASE    database name (default: interpunct)
//   INTERPUNCT_PG_USER        role (default: the current Unix user)
//
// Development and tests: $INTERPUNCT_CONFIG_DIR/knexfile.json (default ./config/knexfile.json),
// the entry for NODE_ENV (default "development").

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

const config = knexConfig();
const connection: KnexT | undefined = config ? Knex(config) : undefined;

/** The database. Throws if none is configured (no knexfile, see above). */
export function db(): KnexT {
	if (!connection) throw new Error("No database configured");
	return connection;
}

/** Whether the connection is Postgres (else SQLite). */
export function isPostgres(knex: KnexT): boolean {
	return (knex.client as KnexT.Client).config.client === "pg";
}
