// migrations/20261211160100_games_to_elements.js on SQLite: every readable `games` row is
// copied into `elements` under its id, and new elements still get ids from 2^31.
// (The scenario test games-migration.test.ts plays copied games, on Postgres too in CI.)

import { createRequire } from "node:module";
import path from "node:path";
import knexFactory, { type Knex } from "knex";
import { describe, expect, it } from "vitest";
import { ElementStore } from "../../src/bot/framework/elements";

const require_ = createRequire(import.meta.url);
type Migration = {
	up(knex: Knex): Promise<void>;
	down(knex: Knex): Promise<void>;
};
const migration = (name: string) =>
	require_(path.resolve(__dirname, "../../migrations", name)) as Migration;
const before = [
	"20210526132631_games.js",
	"20261211100000_games_last_used.js",
	"20261211120000_elements.js",
].map(migration);
const copy = migration("20261211160100_games_to_elements.js");

async function db() {
	const knex = knexFactory({
		client: "better-sqlite3",
		connection: { filename: ":memory:" },
		useNullAsDefault: true,
	});
	for (const m of before) await m.up(knex);
	return knex;
}

describe("games → elements", () => {
	it("copies each game with its id, kind, stage, state and last_used", async () => {
		const knex = await db();
		const ttt = { mode: "joining", first_player: "123" };
		await knex("games").insert([
			{
				id: 7,
				data: JSON.stringify({ kind: "TTT", stage: 3, state: ttt }),
				last_used: 1000,
			},
			{
				id: 2147483647,
				data: JSON.stringify({
					kind: "CALC",
					stage: 0,
					state: { current: "" },
				}),
				last_used: 2000,
			},
			// unplayable rows: not copied
			{ id: 8, data: "{not json", last_used: 1 },
			{ id: 9, data: JSON.stringify({ state: {} }), last_used: 1 },
		]);
		await copy.up(knex);
		const rows = await knex("elements").orderBy("id");
		expect(rows).toEqual([
			{
				id: 7,
				kind: "TTT",
				stage: 3,
				state: JSON.stringify(ttt),
				last_used: 1000,
			},
			{
				id: 2147483647,
				kind: "CALC",
				stage: 0,
				state: '{"current":""}',
				last_used: 2000,
			},
		]);
		// new elements keep coming from 2^31 on
		const store = new ElementStore(() => knex);
		expect(await store.insert("X", {}, 0)).toBe(2 ** 31);
		expect(await store.load(7)).toEqual({
			kind: "TTT",
			stage: 3,
			state: ttt,
		});
		// down removes the copies, not the framework's own elements
		await copy.down(knex);
		expect((await knex("elements").select("id")).map((r) => r.id)).toEqual([
			2 ** 31,
		]);
		await knex.destroy();
	});

	it("copies more games than one batch", async () => {
		const knex = await db();
		const games = Array.from({ length: 1234 }, (_, i) => ({
			id: i + 1,
			data: JSON.stringify({ kind: "C4", stage: i % 3, state: { i } }),
			last_used: i,
		}));
		for (let i = 0; i < games.length; i += 200)
			await knex("games").insert(games.slice(i, i + 200));
		await copy.up(knex);
		const { n } = (await knex("elements").count({ n: "*" }))[0]!;
		expect(Number(n)).toBe(1234);
		expect(await new ElementStore(() => knex).load(1234)).toEqual({
			kind: "C4",
			stage: 1233 % 3,
			state: { i: 1233 },
		});
		await knex.destroy();
	});
});
