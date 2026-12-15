// The databases tests make and drop. By default a SQLite file in the test's own temp dir;
// with TEST_PG_URL=postgres://user@127.0.0.1:5432/postgres a database of its own on that
// server (the production dialect), dropped again when the test is done. No vitest here: the
// demo runs the harness as a plain node script too.

import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Knex } from "knex";

const ROOT = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../..",
);
const require_ = createRequire(path.join(ROOT, "package.json"));

/** The Postgres server the suite runs on, or undefined for SQLite. */
export const PG_URL = process.env.TEST_PG_URL;

/** A test database: its name on Postgres, and how knex connects to it. */
export type TestDb = { name: string; config: Knex.Config };

/**
 * The database `name` (letters, digits and `_` once cleaned up): on Postgres that database,
 * else `<dir>/<name>.db`. Nothing is created yet (createTestDb).
 */
export function testDb(dir: string, name: string): TestDb {
	const clean = name.replace(/\W/g, "_").toLowerCase();
	if (PG_URL) {
		const url = new URL(PG_URL);
		url.pathname = "/" + clean;
		return {
			name: clean,
			config: { client: "pg", connection: url.toString() },
		};
	}
	return {
		name: clean,
		config: {
			client: "better-sqlite3",
			connection: { filename: path.join(dir, clean + ".db") },
			useNullAsDefault: true,
		},
	};
}

/** A connection pool to the database; the caller destroys it. */
export function openTestDb(db: TestDb): Knex {
	return (require_("knex") as typeof import("knex").knex)(db.config);
}

/** One statement on the Postgres server itself (not in a test's database). */
async function onServer(sql: string): Promise<void> {
	const admin = openTestDb({
		name: "",
		config: { client: "pg", connection: PG_URL },
	});
	try {
		await admin.raw(sql);
	} finally {
		await admin.destroy();
	}
}

/** Makes the database (SQLite makes its file on first use). */
export async function createTestDb(db: TestDb): Promise<void> {
	if (PG_URL) await onServer(`CREATE DATABASE "${db.name}"`);
}

/** Drops the database, closing whatever is still connected (a SQLite file goes with its dir). */
export async function dropTestDb(db: TestDb): Promise<void> {
	if (PG_URL)
		await onServer(`DROP DATABASE IF EXISTS "${db.name}" WITH (FORCE)`);
}
