// Running the migrations (src/db/migrations.ts): a new database gets the baseline and what
// follows it; a database that ran every migration squashed into the baseline (production)
// records the baseline in their place and runs only what follows it, keeping its data; one
// that ran only some of them is refused. Runs on SQLite, or on Postgres with TEST_PG_URL.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { knex as Knex, type Knex as KnexT } from "knex";
import { afterEach, describe, expect, it } from "vitest";
import { BASELINE, SQUASHED, migrateLatest } from "../../src/db/migrations";

const PG_URL = process.env.TEST_PG_URL;
const MIGRATIONS = path.join(__dirname, "../../migrations");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-migrations-"));
const open: { knex: KnexT; name: string }[] = [];
let made = 0;

async function freshDb(): Promise<KnexT> {
	const name = `ipbot_mig_${process.pid}_${made++}`;
	let knex: KnexT;
	if (PG_URL) {
		const admin = Knex({ client: "pg", connection: PG_URL });
		await admin.raw(`CREATE DATABASE "${name}"`);
		await admin.destroy();
		knex = Knex({
			client: "pg",
			connection: Object.assign(new URL(PG_URL), {
				pathname: "/" + name,
			}).toString(),
		});
	} else
		knex = Knex({
			client: "better-sqlite3",
			connection: { filename: path.join(dir, name + ".db") },
			useNullAsDefault: true,
		});
	open.push({ knex, name });
	return knex;
}

afterEach(async () => {
	for (const { knex, name } of open.splice(0)) {
		await knex.destroy();
		if (PG_URL) {
			const admin = Knex({ client: "pg", connection: PG_URL });
			await admin.raw(`DROP DATABASE IF EXISTS "${name}"`);
			await admin.destroy();
		}
	}
});

const recorded = async (knex: KnexT) =>
	(
		await knex<{ name: string; batch: number }>("knex_migrations")
			.orderBy("id")
			.select("name", "batch")
	).map((r) => `${r.name} (batch ${r.batch})`);

/** The migration files after the baseline. */
const later = fs
	.readdirSync(MIGRATIONS)
	.filter((f) => f.endsWith(".js") && f > BASELINE)
	.sort();

/**
 * A database as production has it: the schema the squashed migrations left (the baseline's),
 * with each of them recorded in batches as they ran, and `squashed` of them recorded.
 */
async function oldDb(squashed: readonly string[] = SQUASHED): Promise<KnexT> {
	const knex = await freshDb();
	await knex.migrate.up({ directory: MIGRATIONS, name: BASELINE });
	await knex("knex_migrations").delete();
	await knex("knex_migrations").insert(
		squashed.map((name, i) => ({
			name,
			batch: 1 + Math.floor(i / 10),
			migration_time: new Date(),
		})),
	);
	await knex("guilds").insert({ id: "1", prefix: "q!" });
	return knex;
}

describe("migrations", () => {
	it("a new database runs the baseline and every migration after it", async () => {
		const knex = await freshDb();
		const [batch, ran] = await migrateLatest(knex, MIGRATIONS);
		expect(batch).toBe(1);
		expect(ran).toEqual([BASELINE, ...later]);
		expect(await knex.schema.hasTable("guilds")).toBe(true);
	});

	it("a database that ran every squashed migration records the baseline in their place, runs only what follows it, and keeps its data", async () => {
		const knex = await oldDb();
		const lastBatch = 1 + Math.floor((SQUASHED.length - 1) / 10);
		// the baseline would fail here: its tables exist
		const [, ran] = await migrateLatest(knex, MIGRATIONS);
		expect(ran).toEqual(later);
		expect(await recorded(knex)).toEqual([
			`${BASELINE} (batch ${lastBatch})`,
			...later.map((name) => `${name} (batch ${lastBatch + 1})`),
		]);
		expect(
			await knex("guilds").where({ id: "1" }).select("prefix"),
		).toEqual([{ prefix: "q!" }]);
		// and from then on it's like any other
		expect(await migrateLatest(knex, MIGRATIONS)).toEqual([
			lastBatch + (later.length ? 1 : 0),
			[],
		]);
	});

	it("a database that ran only some of them is refused, and nothing changes", async () => {
		const knex = await oldDb(SQUASHED.slice(0, -1));
		const before = await recorded(knex);
		await expect(migrateLatest(knex, MIGRATIONS)).rejects.toThrow(
			`The database ran ${SQUASHED.length - 1} of the ${SQUASHED.length} migrations squashed into ${BASELINE}.`,
		);
		expect(await recorded(knex)).toEqual(before);
	});

	it("the squashed migrations' names: unique, in order, all before the baseline", () => {
		expect(new Set(SQUASHED).size).toBe(SQUASHED.length);
		expect([...SQUASHED].sort()).toEqual(SQUASHED);
		expect(SQUASHED.every((n) => n < BASELINE)).toBe(true);
		// two of them share a timestamp; knex orders them by name
		expect(SQUASHED).toContain("20261211120000_elements.js");
		expect(SQUASHED).toContain("20261211120000_stats_daily.js");
	});
});
