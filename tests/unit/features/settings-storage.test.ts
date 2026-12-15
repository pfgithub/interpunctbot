// The guild's settings row (src/db/guild-row.ts): changes to a JSON setting (updateJson, and
// each feature's update through it: autodelete, custom commands, quickrank, tickets,
// pinbottom, autoban, welcome) made at the same time all land, and the process cache
// forgets a guild. Runs on SQLite, or on Postgres with TEST_PG_URL (as the scenarios).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { knex as Knex, type Knex as KnexT } from "knex";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type GuildRowT from "../../../src/db/guild-row";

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

let GuildRow: typeof GuildRowT;
let ad: typeof import("../../../src/bot/features/autodelete/storage");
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
	GuildRow = (await import("../../../src/db/guild-row")).default;
	ad = await import("../../../src/bot/features/autodelete/storage");
});

afterAll(async () => {
	await (await import("../../../src/db/connection")).db().destroy();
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
		rules: { id: number; pausedIn: string[] }[];
		nextId: number;
	};
}

/** A rule that deletes every message in `channel`, or starting with `prefix` anywhere. */
const rule = (where: { channel: string } | { prefix: string }) => ({
	type: "delete" as const,
	channels: "channel" in where ? [where.channel] : [],
	users: [],
	roles: [],
	messages:
		"prefix" in where
			? { type: "prefix" as const, prefixes: [where.prefix] }
			: { type: "all" as const },
	afterMs: 1,
	keepRoles: [],
	onlyRoles: [],
	disabled: false,
	pausedIn: [],
});

describe("autodelete rules", () => {
	it("pausing a rule while another is added and one removed: every change lands", async () => {
		const guild = "400000000000000001";
		await ad.addRule(guild, rule({ channel: "1" }));
		await ad.addRule(guild, rule({ channel: "2" }));
		await ad.loadRules(guild); // cached, as the handler finds it
		const results = await Promise.all([
			ad.saveRulePaused(guild, 1, "1", true),
			ad.addRule(guild, rule({ prefix: "!" })),
			ad.removeRule(guild, 2),
		]);
		expect(results).toEqual([true, { id: 3 }, true]);
		const expected = {
			rules: [
				{ ...rule({ channel: "1" }), id: 1, pausedIn: ["1"] },
				{ ...rule({ prefix: "!" }), id: 3 },
			],
			nextId: 4,
		};
		expect(await stored(guild)).toEqual(expected);
		// and what the process reads next (its cache)
		expect(await ad.loadRules(guild)).toEqual(expected.rules);
	});

	it("two rules added at once can't pass the server's limit", async () => {
		const guild = "400000000000000002";
		await knex("guilds").insert({
			id: guild,
			prefix: "ip!",
			autodelete_limit: 2,
		});
		await ad.addRule(guild, rule({ prefix: "a" }));
		const results = await Promise.all(
			["b", "c"].map((prefix) => ad.addRule(guild, rule({ prefix }))),
		);
		// either add can take the row first (on Postgres they run on separate connections):
		// one gets id 2, the other the limit
		const winner = results.findIndex((r) => "id" in r);
		expect(results[winner]).toEqual({ id: 2 });
		expect(results[1 - winner]).toEqual({ limit: 2 });
		expect((await stored(guild)).rules).toEqual([
			{ ...rule({ prefix: "a" }), id: 1 },
			{ ...rule({ prefix: ["b", "c"][winner]! }), id: 2 },
		]);
	});

	it("an update after the guild's row was deleted fails and stores nothing", async () => {
		const guild = "400000000000000003";
		const row = new GuildRow(guild);
		await row.loadRow(); // the row exists, and this instance has loaded it
		// the bot leaves: its data deletion runs before the update's transaction
		await new GuildRow(guild).deleteAllData();
		await expect(
			row.updateJson(
				"autodelete",
				() => ({ nextId: 1 }),
				(field) => {
					field.nextId++;
				},
			),
		).rejects.toThrow("no settings row");
		expect(await knex("guilds").where({ id: guild })).toEqual([]);
	});

	it("an update on an instance made after the deletion makes the row again, as set does", async () => {
		const guild = "400000000000000004";
		await new GuildRow(guild).loadRow();
		await new GuildRow(guild).deleteAllData();
		// a handler that starts after the deletion: its instance loads (so creates) the row
		await ad.addRule(guild, rule({ channel: "1" }));
		const rows = (await knex("guilds").where({ id: guild })) as {
			prefix: string;
			autodelete: unknown;
		}[];
		expect(rows.map((r) => r.prefix)).toEqual(["ip!"]);
		expect(rows[0]!.autodelete).toBeTruthy();
	});

	it("an async change is a type error (it runs inside the transaction)", () => {
		const check = () =>
			new GuildRow("1").updateJson(
				"autodelete",
				() => ({ nextId: 1 }),
				// @ts-expect-error -- the change must not be async
				async (field) => field.nextId,
			);
		expect(typeof check).toBe("function");
	});
});

describe("updateJson", () => {
	// SQLite returns the text, Postgres the parsed value
	const options = (value: unknown) =>
		(typeof value === "string" ? JSON.parse(value) : (value ?? {})) as {
			[channel: string]: { message?: string };
		};
	const channels = async (guild: string) =>
		Object.keys(options(await new GuildRow(guild).load("pinbottom")));

	it("changes made at the same time to another JSON setting all land", async () => {
		const guild = "400000000000000006";
		await new GuildRow(guild).loadRow();
		await Promise.all(
			["1", "2", "3", "4", "5"].map((channel) =>
				new GuildRow(guild).updateJson("pinbottom", options, (all) => {
					all[channel] = { message: "hi " + channel };
				}),
			),
		);
		expect((await channels(guild)).sort()).toEqual([
			"1",
			"2",
			"3",
			"4",
			"5",
		]);
	});

	it("a change that leaves the value as it was writes nothing", async () => {
		const guild = "400000000000000005";
		const result = await new GuildRow(guild).updateJson(
			"pinbottom",
			options,
			(all) => Object.keys(all).length,
		);
		expect(result).toBe(0);
		const [row] = await knex("guilds").where({ id: guild });
		expect(row.pinbottom).toBeNull();
	});

	it("a change to an unset setting stores it", async () => {
		const guild = "400000000000000007";
		await new GuildRow(guild).updateJson("pinbottom", options, (all) => {
			all["1"] = { message: "hi" };
		});
		expect(await channels(guild)).toEqual(["1"]);
	});
});

// Each feature's change to its settings: two at the same moment (two commands, or a
// command and a pinbottom repost) must both land.
describe("feature settings changed at the same time", () => {
	async function newGuild(id: string) {
		await new GuildRow(id).loadRow();
		return id;
	}

	it("custom commands: two adds both land", async () => {
		const g = await newGuild("500000000000000001");
		const cc =
			await import("../../../src/bot/features/custom-commands/storage");
		await Promise.all(
			["a", "b"].map((name) =>
				cc.updateCustomCommands(g, (all) => {
					all[name] = { type: "reply", text: name };
				}),
			),
		);
		expect(Object.keys(await cc.loadCustomCommands(g)).sort()).toEqual([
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
					qrc.byTime.push({ ms: 1, when: "under", role });
				}),
			),
		);
		expect(
			(await qr.loadQuickrankConfig(g)).byTime.map((t) => t.role).sort(),
		).toEqual(["1", "2"]);
	});

	it("tickets: two settings changed, both land", async () => {
		const g = await newGuild("500000000000000003");
		const tk = await import("../../../src/bot/features/tickets/storage");
		await Promise.all([
			tk.updateTicketConfig(g, (settings) => {
				settings.category = "1";
			}),
			tk.updateTicketConfig(g, (settings) => {
				settings.autoclose = 60000;
			}),
		]);
		const settings = await tk.loadTicketConfig(g);
		expect([settings.category, settings.autoclose]).toEqual(["1", 60000]);
	});

	it("pinbottom: two channels changed, both land", async () => {
		const g = await newGuild("500000000000000004");
		const pb = await import("../../../src/bot/features/pinbottom/storage");
		await Promise.all(
			["1", "2"].map((channel) =>
				pb.updatePinbottom(g, channel, (p) => {
					p.message = "hi";
				}),
			),
		);
		const set = await Promise.all(
			["1", "2"].map(
				async (c) => (await pb.loadPinbottom(g, c))?.message,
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
		expect((await ab.loadAutobanWords(g)).sort()).toEqual(["a", "b"]);
	});

	it("autoban: an add and a remove at the same time both land", async () => {
		const g = await newGuild("500000000000000007");
		const ab = await import("../../../src/bot/features/autoban/storage");
		await ab.addAutobanWords(g, ["a", "b"]);
		await Promise.all([
			ab.addAutobanWords(g, ["c", "a"]),
			ab.removeAutobanWords(g, new Set(["b"])),
		]);
		expect((await ab.loadAutobanWords(g)).sort()).toEqual(["a", "c"]);
	});

	it("welcome: welcome and goodbye set together, both land", async () => {
		const g = await newGuild("500000000000000006");
		const wl = await import("../../../src/bot/features/welcome/storage");
		const message = { message: "hi", channel: "1" };
		await Promise.all([
			wl.saveMemberMessage(g, "welcome", message),
			wl.saveMemberMessage(g, "goodbye", message),
		]);
		const set = await Promise.all([
			wl.loadMemberMessage(g, "welcome"),
			wl.loadMemberMessage(g, "goodbye"),
		]);
		expect(set).toEqual([message, message]);
	});
});

describe("the settings cache", () => {
	it("an instance loaded before GuildRow.forget doesn't cache its old row again", async () => {
		const guild = "300000000000000001";
		await knex("guilds").insert({ id: guild, prefix: "old!" });
		// a handler loaded the row; meanwhile the data is deleted and the guild forgotten
		const before = new GuildRow(guild);
		await before.loadRow();
		await knex("guilds").where({ id: guild }).del();
		GuildRow.forget(guild);
		// the handler goes on reading
		expect(await before.load("prefix")).toBe("old!");
		// a later handler reads the database again (and makes a new row)
		expect(await new GuildRow(guild).load("prefix")).toBe("ip!");
	});
});
