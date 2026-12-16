// The bot's database in the tests and the demo: made, migrated, queried and dropped. By
// default a SQLite file in the test's own temp dir; with
// TEST_PG_URL=postgres://user@127.0.0.1:5432/postgres a database of its own on that server
// (the production dialect), dropped again when the test is done. No vitest here: the demo
// runs it as a plain node script too.

import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Knex } from "knex";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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

/** Makes the database and runs `root`'s migrations with its build's runner. */
export async function migrateTestDb(db: TestDb, root: string): Promise<void> {
	await createTestDb(db);
	const knex = openTestDb(db);
	try {
		const runner = path.join(root, "built/src/db/migrations.js");
		// a checkout from before the runner (a demo's older ref) ran knex's own
		if (!fs.existsSync(runner)) {
			await knex.migrate.latest({
				directory: path.join(root, "migrations"),
			});
			return;
		}
		// the build's runner: it knows the migrations squashed into the baseline
		const { migrateLatest } = require_(
			runner,
		) as typeof import("../src/db/migrations.ts");
		await migrateLatest(knex, path.join(root, "migrations"));
	} finally {
		await knex.destroy();
	}
}

/** One query on the database, through a pool of its own: the rows. */
export async function queryTestDb(
	db: TestDb,
	sql: string,
	bindings: readonly Knex.RawBinding[] = [],
): Promise<any[]> {
	const knex = openTestDb(db);
	try {
		const res = await knex.raw(sql, bindings);
		return PG_URL ? res.rows : res;
	} finally {
		await knex.destroy();
	}
}

/**
 * A connection pool to the bot's database, for a test that needs more than `query` (e.g. a
 * transaction held open while the bot works). The caller destroys it.
 */
export function openDb(bot: { db: TestDb }): Knex {
	return openTestDb(bot.db);
}

/** A JSON column's value: SQLite returns the text, Postgres the parsed value. */
export function dbJson<T = any>(value: unknown): T {
	return (typeof value === "string" ? JSON.parse(value) : value) as T;
}
