// The migrations make the schema src/db/tables.ts describes: the same tables, and in each
// the same columns, of the same kinds, nullable where it says so. Runs on SQLite, or on
// Postgres with TEST_PG_URL.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Knex as KnexT } from "knex";
import { afterAll, beforeAll, expect, it } from "vitest";
import { migrateLatest } from "../../../src/db/migrations";
import { TABLES } from "../../../src/db/tables";
import {
	createTestDb,
	dropTestDb,
	openTestDb,
	PG_URL,
	testDb,
} from "../../../sim/test-db";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-schema-"));
const db = testDb(dir, "ipbot_schema_" + String(process.pid));
let knex: KnexT;

beforeAll(async () => {
	await createTestDb(db);
	knex = openTestDb(db);
	await migrateLatest(knex, path.join(__dirname, "../../../migrations"));
});

afterAll(async () => {
	await knex.destroy();
	await dropTestDb(db);
	fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * A database type as tables.ts names its kind. SQLite's integers are all 64-bit (an
 * autoincrement key is `integer` whatever it was made as), so there bigint is integer.
 */
function kindOf(type: string): string {
	const t = type.toLowerCase();
	if (!PG_URL && t === "bigint") return "integer";
	if (t.startsWith("varchar") || t === "character varying") return "string";
	if (t === "double precision" || t === "float") return "float";
	return t;
}

/** Every table's columns as `name: kind` or `name: kind?`, sorted. */
async function migrated(): Promise<Record<string, string[]>> {
	// null-prototype: keyed by table names the database returns
	const out = Object.create(null) as Record<string, string[]>;
	if (PG_URL) {
		const rows = (
			await knex.raw<{
				rows: {
					table_name: string;
					column_name: string;
					data_type: string;
					is_nullable: string;
				}[];
			}>(
				"select table_name, column_name, data_type, is_nullable from information_schema.columns where table_schema = current_schema() and table_name not like 'knex_%'",
			)
		).rows;
		for (const r of rows)
			(out[r.table_name] ??= []).push(
				`${r.column_name}: ${kindOf(r.data_type)}${r.is_nullable === "YES" ? "?" : ""}`,
			);
	} else {
		const tables = await knex.raw<{ name: string }[]>(
			"select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like 'knex_%'",
		);
		for (const { name } of tables) {
			const columns = await knex.raw<
				{ name: string; type: string; notnull: number; pk: number }[]
			>(`pragma table_info('${name}')`);
			out[name] = columns.map(
				(c) =>
					`${c.name}: ${kindOf(c.type.replace(/\(.*\)$/, ""))}${c.notnull || c.pk ? "" : "?"}`,
			);
		}
	}
	for (const columns of Object.values(out)) columns.sort();
	return out;
}

it("the migrated database has the tables and columns tables.ts describes", async () => {
	const described = Object.fromEntries(
		Object.entries(TABLES).map(([name, t]) => [
			name,
			Object.entries(t.columns)
				.map(
					([column, spec]) =>
						`${column}: ${kindOf(spec.replace("?", ""))}${spec.endsWith("?") ? "?" : ""}`,
				)
				.sort(),
		]),
	);
	expect(await migrated()).toEqual(described);
});
