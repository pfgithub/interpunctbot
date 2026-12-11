// The autodelete rules in the guild's settings row (src/Database.ts): changes made at the
// same time all land. Runs on SQLite, or on Postgres with TEST_PG_URL (as the scenarios).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { knex as Knex, type Knex as KnexT } from "knex";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type DatabaseT from "../../src/Database";

// Database reports parse errors to the bot's error channel, which needs the bot
vi.mock("../../src/events/errorChannel", () => ({ logError: () => {} }));

const PG_URL = process.env.TEST_PG_URL;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-unit-"));
const dbName = "ipbot_unit_" + path.basename(dir).replace(/\W/g, "_");
const config = PG_URL
	? {
			client: "pg",
			connection: Object.assign(new URL(PG_URL), {
				pathname: "/" + dbName.toLowerCase(),
			}).toString(),
		}
	: {
			client: "better-sqlite3",
			connection: { filename: path.join(dir, "test.db") },
			useNullAsDefault: true,
		};

let Database: typeof DatabaseT;
let knex: KnexT;

beforeAll(async () => {
	if (PG_URL) {
		const admin = Knex({ client: "pg", connection: PG_URL });
		await admin.raw(`CREATE DATABASE "${dbName.toLowerCase()}"`);
		await admin.destroy();
	}
	knex = Knex(config);
	await knex.migrate.latest({
		directory: path.join(__dirname, "../../migrations"),
	});
	fs.writeFileSync(
		path.join(dir, "knexfile.json"),
		JSON.stringify({ test: config }),
	);
	process.env.INTERPUNCT_CONFIG_DIR = dir;
	process.env.NODE_ENV = "test";
	Database = (await import("../../src/Database")).default;
});

afterAll(async () => {
	await (await import("../../src/db")).globalKnex?.destroy();
	await knex.destroy();
	if (PG_URL) {
		const admin = Knex({ client: "pg", connection: PG_URL });
		await admin.raw(`DROP DATABASE IF EXISTS "${dbName.toLowerCase()}"`);
		await admin.destroy();
	}
	fs.rmSync(dir, { recursive: true, force: true });
});

async function stored(guild: string) {
	const [row] = await knex("guilds").where({ id: guild });
	const value: unknown = row.autodelete;
	// SQLite returns the text, Postgres the parsed value
	return (typeof value === "string" ? JSON.parse(value) : value) as {
		rules: { id: number; paused_channels?: string[] }[];
		nextID: number;
	};
}

describe("autodelete rules", () => {
	it("KNOWN BUG: pausing a rule while another is added loses one change", async () => {
		const guild = "400000000000000001";
		const db = new Database(guild);
		await db.addAutodelete({ type: "channel", channel: "1", duration: 1 });
		await Promise.all([
			db.setAutodeletePaused(1, "1", true),
			new Database(guild).addAutodelete({
				type: "prefix",
				prefix: "!",
				duration: 1,
			}),
		]);
		const { rules } = await stored(guild);
		// one of the two writes is lost
		expect(
			rules.length === 2 && rules[0].paused_channels !== undefined,
		).toBe(false);
	});
});
