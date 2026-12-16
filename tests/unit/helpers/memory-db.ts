// An in-memory SQLite database with the real schema, for unit tests of what stores elements.

import { createRequire } from "node:module";
import path from "node:path";
import knexFactory from "knex";
import { ElementStore } from "../../../src/bot/framework/elements/store";

const require_ = createRequire(import.meta.url);
const migration = require_(
	path.resolve(__dirname, "../../../migrations/20261215000000_baseline.js"),
) as { up(knex: unknown): Promise<void> };

/** A fresh SQLite database with the `elements` table (the real schema). */
export async function memoryDb() {
	const knex = knexFactory({
		client: "better-sqlite3",
		connection: { filename: ":memory:" },
		useNullAsDefault: true,
	});
	await migration.up(knex);
	return { knex, elements: new ElementStore(() => knex) };
}

/** The element store of a fresh memoryDb(). */
export async function memoryElements(): Promise<ElementStore> {
	return (await memoryDb()).elements;
}
