// The guild's settings row (src/db/database.ts): changes to a JSON setting (updateJson, and
// each feature's update through it: autodelete, custom commands, quickrank, tickets,
// pinbottom, autoban, welcome) made at the same time all land, and the process cache
// forgets a guild. Runs on SQLite, or on Postgres with TEST_PG_URL (as the scenarios).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { knex as Knex, type Knex as KnexT } from "knex";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type DatabaseT from "../../../src/db/database";

// Database reports parse errors to the bot's error channel, which needs the bot
vi.mock("../../../src/bot/events/error-channel", () => ({
	logError: () => {},
}));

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
let addRule: typeof import("../../../src/bot/features/autodelete/storage").addRule;
let knex: KnexT;

beforeAll(async () => {
	if (PG_URL) {
		const admin = Knex({ client: "pg", connection: PG_URL });
		await admin.raw(`CREATE DATABASE "${dbName.toLowerCase()}"`);
		await admin.destroy();
	}
	knex = Knex(config);
	await knex.migrate.latest({
		directory: path.join(__dirname, "../../../migrations"),
	});
	fs.writeFileSync(
		path.join(dir, "knexfile.json"),
		JSON.stringify({ test: config }),
	);
	process.env.INTERPUNCT_CONFIG_DIR = dir;
	process.env.NODE_ENV = "test";
	Database = (await import("../../../src/db/database")).default;
	({ addRule } =
		await import("../../../src/bot/features/autodelete/storage"));
});

afterAll(async () => {
	await (await import("../../../src/db/knex")).globalKnex?.destroy();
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
	it("pausing a rule while another is added and one removed: every change lands", async () => {
		const guild = "400000000000000001";
		const db = new Database(guild);
		await db.addAutodelete({ type: "channel", channel: "1", duration: 1 });
		await db.addAutodelete({ type: "channel", channel: "2", duration: 1 });
		await db.getAutodelete(); // cached, as the handler finds it
		const results = await Promise.all([
			db.setAutodeletePaused(1, "1", true),
			new Database(guild).addAutodelete({
				type: "prefix",
				prefix: "!",
				duration: 1,
			}),
			new Database(guild).removeAutodelete(2),
		]);
		expect(results).toEqual([true, 3, true]);
		const expected = {
			rules: [
				{
					type: "channel",
					channel: "1",
					duration: 1,
					id: 1,
					paused_channels: ["1"],
				},
				{ type: "prefix", prefix: "!", duration: 1, id: 3 },
			],
			nextID: 4,
		};
		expect(await stored(guild)).toEqual(expected);
		// and what the process reads next (its cache)
		expect(await new Database(guild).getAutodelete()).toEqual(expected);
	});

	it("two rules added at once can't pass the server's limit", async () => {
		const guild = "400000000000000002";
		await knex("guilds").insert({
			id: guild,
			prefix: "ip!",
			autodelete_limit: 2,
		});
		await addRule(guild, { type: "prefix", prefix: "a", duration: 1 });
		const results = await Promise.all(
			["b", "c"].map((prefix) =>
				addRule(guild, { type: "prefix", prefix, duration: 1 }),
			),
		);
		// either add can take the row first (on Postgres they run on separate connections):
		// one gets id 2, the other the limit
		const winner = results.findIndex((r) => "id" in r);
		expect(results[winner]).toEqual({ id: 2 });
		expect(results[1 - winner]).toEqual({ limit: 2 });
		expect((await stored(guild)).rules).toEqual([
			{ type: "prefix", prefix: "a", duration: 1, id: 1 },
			{ type: "prefix", prefix: ["b", "c"][winner], duration: 1, id: 2 },
		]);
	});

	it("a rule added after the guild's row was deleted fails and stores nothing", async () => {
		const guild = "400000000000000003";
		const db = new Database(guild);
		await db.getAutodelete(); // the row exists, and this instance has loaded it
		// the bot leaves: its data deletion runs before the add's transaction
		await new Database(guild).deleteAllData();
		await expect(
			db.addAutodelete({
				type: "channel",
				channel: "1",
				duration: 1,
			}),
		).rejects.toThrow("no settings row");
		expect(await knex("guilds").where({ id: guild })).toEqual([]);
	});

	it("an update on an instance made after the deletion makes the row again, as _set does", async () => {
		const guild = "400000000000000004";
		await new Database(guild).getOrLoadData();
		await new Database(guild).deleteAllData();
		// a handler that starts after the deletion: its instance loads (so creates) the row
		await new Database(guild).addAutodelete({
			type: "channel",
			channel: "1",
			duration: 1,
		});
		const rows = (await knex("guilds").where({ id: guild })) as {
			prefix: string;
			autodelete: unknown;
		}[];
		expect(rows.map((r) => r.prefix)).toEqual(["ip!"]);
		expect(rows[0]!.autodelete).toBeTruthy();
	});

	it("an async change is a type error (it runs inside the transaction)", () => {
		const check = () =>
			// @ts-expect-error -- the change must not be async
			new Database("1").updateAutodelete(async (field) => field.nextID);
		expect(typeof check).toBe("function");
	});
});

describe("updateJson", () => {
	it("changes made at the same time to another JSON setting all land", async () => {
		const guild = "400000000000000002";
		await new Database(guild).getOrLoadData();
		await Promise.all(
			["1", "2", "3", "4", "5"].map((channel) =>
				new Database(guild).updateJson("channeloptions", {}, (all) => {
					all[channel] = { pinBottom: "hi " + channel };
				}),
			),
		);
		expect(
			Object.keys(await new Database(guild).getChannelOptions()).sort(),
		).toEqual(["1", "2", "3", "4", "5"]);
	});

	it("a change that leaves the value as it was writes nothing", async () => {
		const guild = "400000000000000005";
		const result = await new Database(guild).updateJson(
			"channeloptions",
			{},
			(all) => Object.keys(all).length,
		);
		expect(result).toBe(0);
		const [row] = await knex("guilds").where({ id: guild });
		expect(row.channeloptions).toBeNull();
	});

	it("an unset setting's change leaves the caller's default value as it was", async () => {
		const guild = "400000000000000004";
		const shared: { [key: string]: { pinBottom?: string } } = {};
		await new Database(guild).updateJson(
			"channeloptions",
			shared,
			(all) => {
				all["1"] = { pinBottom: "hi" };
			},
		);
		expect(shared).toEqual({});
		expect(
			Object.keys(await new Database(guild).getChannelOptions()),
		).toEqual(["1"]);
	});
});

// Each feature's change to its settings: two at the same moment (two commands, or a
// command and a pinbottom repost) must both land.
describe("feature settings changed at the same time", () => {
	async function newGuild(id: string) {
		await new Database(id).getOrLoadData();
		return id;
	}

	it("custom commands: two adds both land", async () => {
		const g = await newGuild("500000000000000001");
		const cc =
			await import("../../../src/bot/features/custom-commands/storage");
		await Promise.all(
			["a", "b"].map((name) =>
				cc.updateCustomCommands(g, (all) => {
					all[name] = { type: "command", text: name };
				}),
			),
		);
		expect(Object.keys(await cc.customCommands(g)).sort()).toEqual([
			"a",
			"b",
		]);
	});

	it("quickrank: two adds both land", async () => {
		const g = await newGuild("500000000000000002");
		const qr = await import("../../../src/bot/features/quickrank/storage");
		await Promise.all(
			["1", "2"].map((role) =>
				qr.updateQuickrankConfig(g, (qrc) => {
					qrc.timeAlias.push({ ms: 1, ltgt: "<", role });
				}),
			),
		);
		expect(
			(await qr.quickrankConfig(g)).timeAlias.map((t) => t.role).sort(),
		).toEqual(["1", "2"]);
	});

	it("tickets: two settings changed, both land", async () => {
		const g = await newGuild("500000000000000003");
		const tk = await import("../../../src/bot/features/tickets/storage");
		await Promise.all([
			tk.updateTicketConfig(g, (main) => {
				main.category = "1";
			}),
			tk.updateTicketConfig(g, (main) => {
				main.autoclose = 60000;
			}),
		]);
		const { main } = await tk.ticketConfig(g);
		expect([main.category, main.autoclose]).toEqual(["1", 60000]);
	});

	it("pinbottom: two channels changed, both land", async () => {
		const g = await newGuild("500000000000000004");
		const pb = await import("../../../src/bot/features/pinbottom/storage");
		await Promise.all(
			["1", "2"].map((channel) =>
				pb.updatePinbottom(g, channel, (p) => {
					p.pinBottom = "hi";
				}),
			),
		);
		const set = await Promise.all(
			["1", "2"].map(
				async (c) => (await pb.pinbottomOf(g, c))?.pinBottom,
			),
		);
		expect(set).toEqual(["hi", "hi"]);
	});

	it("autoban: two adds both land", async () => {
		const g = await newGuild("500000000000000005");
		const ab = await import("../../../src/bot/features/autoban/storage");
		await Promise.all([
			ab.addAutobanWords(g, ["a"]),
			ab.addAutobanWords(g, ["b"]),
		]);
		expect((await ab.autobanWords(g)).sort()).toEqual(["a", "b"]);
	});

	it("welcome: setting one on a server set up by the old bot keeps the other's old message", async () => {
		const g = "500000000000000007";
		await knex("guilds").insert({
			id: g,
			prefix: "ip!",
			goodbye: "bye %s",
		});
		const wl = await import("../../../src/bot/features/welcome/storage");
		await wl.setMemberMessage(g, "welcome", { action: "none" });
		expect(await wl.memberMessage(g, "goodbye")).toEqual({
			action: "message",
			message: "bye {Name}",
			channel: "{SystemMessagesChannel}",
		});
	});

	it("welcome: welcome and goodbye set together, both land", async () => {
		const g = await newGuild("500000000000000006");
		const wl = await import("../../../src/bot/features/welcome/storage");
		const message = {
			action: "message",
			message: "hi",
			channel: "1",
		} as const;
		await Promise.all([
			wl.setMemberMessage(g, "welcome", message),
			wl.setMemberMessage(g, "goodbye", message),
		]);
		const set = await Promise.all([
			wl.memberMessage(g, "welcome"),
			wl.memberMessage(g, "goodbye"),
		]);
		expect(set).toEqual([message, message]);
	});
});

describe("the settings cache", () => {
	it("an instance loaded before Database.forget doesn't cache its old row again", async () => {
		const guild = "300000000000000001";
		await knex("guilds").insert({ id: guild, prefix: "old!" });
		// a handler loaded the row; meanwhile the data is deleted and the guild forgotten
		const before = new Database(guild);
		await before.getOrLoadData();
		await knex("guilds").where({ id: guild }).del();
		Database.forget(guild);
		// the handler goes on reading
		expect(await before.getPrefix()).toBe("old!");
		// a later handler reads the database again (and makes a new row)
		expect(await new Database(guild).getPrefix()).toBe("ip!");
	});
});
