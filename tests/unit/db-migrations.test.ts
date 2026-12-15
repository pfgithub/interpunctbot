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

	it("typed settings: the ticket and quickrank settings get readable keys, and down gives the old ones back", async () => {
		const knex = await freshDb();
		await knex.migrate.up({ directory: MIGRATIONS, name: BASELINE });
		const ticket = {
			main: {
				category: "10",
				joinmsg: "Hi {Mention}",
				joinmsgMentions: { parse: [], users: [], roles: ["11"] },
				logs: { pretty: "12" },
				deletetime: 5000,
				enable_assignment: true,
				messages: { doublejoin: "Here", selfassign: "Mine" },
				creator_cannot_close: true,
				dm_on_close: false,
				ping: "<@&11>",
			},
		};
		const quickrank = {
			nameAlias: { "sub-10": { name: "SUB-10", role: "20" } },
			timeAlias: [
				{ ms: 600000, ltgt: "<", role: "20" },
				{ ms: 1200000, ltgt: ">", role: "21" },
			],
			emojiAlias: { "30": { role: "20" } },
			providesAlias: { "20": [{ role: "21" }] },
			managerRole: "22",
		};
		await knex("guilds").insert({
			id: "1",
			prefix: "ip!",
			ticket: JSON.stringify(ticket),
			quickrank: JSON.stringify(quickrank),
		});
		await knex("elements").insert({
			kind: "TICKETS",
			stage: 0,
			state: JSON.stringify(ticket),
			last_used: 0,
		});
		const read = async () => {
			const [row] = await knex("guilds").select("ticket", "quickrank");
			const [element] = await knex("elements").select("state");
			const parse = (v: unknown): unknown =>
				typeof v === "string" ? JSON.parse(v) : v;
			return {
				ticket: parse(row.ticket),
				quickrank: parse(row.quickrank),
				panel: parse(element.state),
			};
		};

		await knex.migrate.up({ directory: MIGRATIONS });
		const settings = {
			category: "10",
			welcome: "Hi {Mention}",
			welcomeMentions: { parse: [], users: [], roles: ["11"] },
			logsChannel: "12",
			deleteAfter: 5000,
			claiming: true,
			texts: { alreadyOpen: "Here", claimed: "Mine" },
			creatorCannotClose: true,
			dmOnClose: false,
			ping: "<@&11>",
		};
		expect(await read()).toEqual({
			ticket: settings,
			quickrank: {
				byName: { "sub-10": { name: "SUB-10", role: "20" } },
				byTime: [
					{ ms: 600000, when: "under", role: "20" },
					{ ms: 1200000, when: "over", role: "21" },
				],
				byEmoji: { "30": "20" },
				alsoGives: { "20": ["21"] },
				managerRole: "22",
			},
			panel: settings,
		});

		await knex.migrate.down({ directory: MIGRATIONS });
		expect(await read()).toEqual({ ticket, quickrank, panel: ticket });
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
