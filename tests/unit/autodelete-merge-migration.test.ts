// migrations/20261212060000_autodelete_merge_rules.js: rules from the old commands that differ
// only in where or whose messages they delete become one rule of parts.

import { createRequire } from "node:module";
import path from "node:path";
import knexFactory from "knex";
import { describe, expect, it } from "vitest";
import type { AutodeleteRule } from "../../src/bot/features/autodelete/storage";
import { MIGRATIONS, upTo } from "./migrate-to";

const require_ = createRequire(import.meta.url);
const MIGRATION = "20261212060000_autodelete_merge_rules.js";
const { mergeRules } = require_(path.join(MIGRATIONS, MIGRATION)) as {
	mergeRules: (rules: AutodeleteRule[]) => AutodeleteRule[];
};

describe("merging the old autodelete rules", () => {
	it("channel rules with the same time become one rule of their channels", () => {
		expect(
			mergeRules([
				{ id: 1, type: "channel", channel: "10", duration: 5000 },
				{ id: 2, type: "user", user: "7", duration: 5000 },
				{ id: 3, type: "channel", channel: "11", duration: 5000 },
				{ id: 4, type: "channel", channel: "12", duration: 9000 },
			]),
		).toEqual([
			{
				id: 1,
				type: "match",
				duration: 5000,
				channels: ["10", "11"],
				users: [],
				roles: [],
				messages: { type: "all" },
			},
			{ id: 2, type: "user", user: "7", duration: 5000 },
			{ id: 4, type: "channel", channel: "12", duration: 9000 },
		]);
	});
	it("prefixes with the same time and channels merge; different kept roles don't", () => {
		const out = mergeRules([
			{
				id: 1,
				type: "prefix",
				prefix: "!a",
				duration: 1000,
				only_channels: ["5"],
			},
			{
				id: 2,
				type: "prefix",
				prefix: "!b",
				duration: 1000,
				only_channels: ["5"],
			},
			{
				id: 3,
				type: "channel",
				channel: "1",
				duration: 1000,
				apply_roles: { exclude: ["9"], include_only: [] },
			},
			{ id: 4, type: "channel", channel: "2", duration: 1000 },
		]);
		expect(out).toHaveLength(3);
		expect(out[0]).toMatchObject({
			type: "match",
			channels: ["5"],
			messages: { type: "prefix", prefixes: ["!a", "!b"] },
		});
	});
	it("updates the stored rules", async () => {
		const knex = knexFactory({
			client: "better-sqlite3",
			connection: { filename: ":memory:" },
			useNullAsDefault: true,
		});
		try {
			await knex.migrate.latest(upTo(MIGRATION));
			await knex.migrate.down(upTo(MIGRATION));
			const rules = [
				{ id: 1, type: "channel", channel: "10", duration: 5000 },
				{ id: 2, type: "channel", channel: "11", duration: 5000 },
			];
			await knex("guilds").insert({
				id: "1",
				prefix: "ip!",
				autodelete: JSON.stringify({ rules, nextID: 3 }),
			});
			await knex.migrate.latest(upTo(MIGRATION));
			const row = (await knex("guilds").where("id", "1").first()) as {
				autodelete: string;
			};
			const field = JSON.parse(row.autodelete) as {
				rules: AutodeleteRule[];
				nextID: number;
			};
			expect(field.nextID).toBe(3);
			expect(field.rules).toEqual([
				expect.objectContaining({
					id: 1,
					type: "match",
					channels: ["10", "11"],
				}),
			]);
		} finally {
			await knex.destroy();
		}
	});
});
