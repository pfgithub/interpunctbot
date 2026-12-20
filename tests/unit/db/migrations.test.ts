// Running the migrations (src/db/migrations.ts): a new database gets the baseline and what
// follows it; a database that ran every migration squashed into the baseline records the
// baseline in their place and runs only what follows it, keeping its data; one that ran them
// up to the pre-baseline ones (production) runs those first; one missing an earlier one is
// refused. Runs on SQLite, or on Postgres with TEST_PG_URL.

import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { Knex as KnexT } from "knex";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
	BASELINE,
	PRE_BASELINE,
	SQUASHED,
	migrateLatest,
} from "../../../src/db/migrations";
import {
	createTestDb,
	dropTestDb,
	openTestDb,
	testDb,
	type TestDb,
} from "../../../sim/test-db";

const require_ = createRequire(import.meta.url);
const MIGRATIONS = path.join(__dirname, "../../../migrations");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-migrations-"));
const open: { knex: KnexT; db: TestDb }[] = [];
let made = 0;

async function freshDb(): Promise<KnexT> {
	const db = testDb(dir, `ipbot_mig_${process.pid}_${made++}`);
	await createTestDb(db);
	const knex = openTestDb(db);
	open.push({ knex, db });
	return knex;
}

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

afterEach(async () => {
	for (const { knex, db } of open.splice(0)) {
		await knex.destroy();
		await dropTestDb(db);
	}
});

const recorded = async (knex: KnexT) =>
	(
		await knex<{ name: string; batch: number }>("knex_migrations")
			.orderBy("id")
			.select("name", "batch")
	).map((r) => `${r.name} (batch ${r.batch})`);

/** A JSON column's value: SQLite returns the text, Postgres the parsed value. */
const parsed = (v: unknown): unknown =>
	typeof v === "string" ? JSON.parse(v) : v;

/** A migration kept in migrations/pre-baseline/. */
const preBaseline = (name: string) =>
	require_(path.join(MIGRATIONS, "pre-baseline", name)) as {
		down(knex: KnexT): Promise<void>;
	};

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

	it("a database that ran the squashed migrations up to the pre-baseline ones (production) runs those, then records the baseline and runs what follows it", async () => {
		// the schema before the pre-baseline migrations: the baseline's, with theirs undone
		const knex = await freshDb();
		await knex.migrate.up({ directory: MIGRATIONS, name: BASELINE });
		for (const name of [...PRE_BASELINE].reverse())
			await preBaseline(name).down(knex);
		const before = SQUASHED.filter((n) => !PRE_BASELINE.includes(n));
		await knex("knex_migrations").delete();
		await knex("knex_migrations").insert(
			before.map((name, i) => ({
				name,
				batch: 1 + Math.floor(i / 10),
				migration_time: new Date(),
			})),
		);
		const lastBatch = 1 + Math.floor((before.length - 1) / 10);
		await knex("guilds").insert({
			id: "1",
			prefix: "q!",
			welcome: "hi @s",
		});
		await knex("games").insert({
			id: 7,
			data: JSON.stringify({ kind: "TTT", stage: 3, state: { x: 1 } }),
			last_used: 5,
		});
		await knex("timed_events_at2").insert({
			for_guild: "1",
			time: 10,
			completed: false,
			event: JSON.stringify({
				kind: "send_pm",
				user_id: "2",
				message: "tea",
			}),
		});

		const [, ran] = await migrateLatest(knex, MIGRATIONS);
		expect(ran).toEqual(later);
		expect(await recorded(knex)).toEqual([
			`${BASELINE} (batch ${lastBatch + 1})`,
			...later.map((name) => `${name} (batch ${lastBatch + 2})`),
		]);
		// the pre-baseline migrations converted what they convert
		expect(
			await knex("elements").where({ id: 7 }).select("kind", "stage"),
		).toEqual([{ kind: "TTT", stage: 3 }]);
		const [event] = await knex("timed_events").select("event");
		expect(parsed(event.event)).toEqual({
			kind: "feature",
			event: "send_pm",
			guild: "1",
			data: { user_id: "2", message: "tea" },
		});
		const [guild] = await knex("guilds").select(
			"prefix",
			"member_messages",
		);
		expect(guild.prefix).toBe("q!");
		expect(parsed(guild.member_messages)).toMatchObject({
			welcome: { message: expect.stringContaining("hi") as unknown },
		});
		expect(await knex.schema.hasTable("games")).toBe(false);
		expect(await migrateLatest(knex, MIGRATIONS)).toEqual([
			lastBatch + 2,
			[],
		]);
	});

	it("a database that ran only some of them, missing one before the pre-baseline ones, is refused, and nothing changes", async () => {
		const knex = await oldDb(SQUASHED.filter((_, i) => i !== 3));
		const before = await recorded(knex);
		await expect(migrateLatest(knex, MIGRATIONS)).rejects.toThrow(
			`The database ran ${SQUASHED.length - 1} of the ${SQUASHED.length} migrations squashed into ${BASELINE}. Run the migrations of a version of the bot from before the squash first (the first missing one is ${SQUASHED[3]}).`,
		);
		expect(await recorded(knex)).toEqual(before);
	});

	it("typed settings: the ticket and quickrank settings get readable keys and the staff roles as a list, and down gives the old ones back", async () => {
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
				ping: "<@&11> <@&13>",
			},
		};
		// a ping with other text than the staff's mentions stays as it is
		const panelState = {
			main: { ...ticket.main, ping: "<@&11> new ticket" },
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
			state: JSON.stringify(panelState),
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
			staff: ["11", "13"],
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
			panel: { ...settings, staff: ["11"], ping: "<@&11> new ticket" },
		});

		await knex.migrate.down({ directory: MIGRATIONS });
		expect(await read()).toEqual({ ticket, quickrank, panel: panelState });
	});

	it("the squashed migrations' names: unique, in order, all before the baseline", () => {
		expect(new Set(SQUASHED).size).toBe(SQUASHED.length);
		expect([...SQUASHED].sort()).toEqual(SQUASHED);
		expect(SQUASHED.every((n) => n < BASELINE)).toBe(true);
		// the pre-baseline ones: the last of them, each kept as a file
		expect(SQUASHED.slice(-PRE_BASELINE.length)).toEqual(PRE_BASELINE);
		expect(
			fs.readdirSync(path.join(MIGRATIONS, "pre-baseline")).sort(),
		).toEqual(PRE_BASELINE);
		// two of them share a timestamp; knex orders them by name
		expect(SQUASHED).toContain("20261211120000_elements.js");
		expect(SQUASHED).toContain("20261211120000_stats_daily.js");
	});
});

// ---------------------------------------------------------------- stored settings' forms

const TYPED_SETTINGS = "20261215100000_typed_settings_and_names.js";

describe(TYPED_SETTINGS, () => {
	/**
	 * The first guild's autodelete, custom_commands and member messages (the `events`
	 * column, before the migration), and the second's member messages.
	 */
	async function settings(knex: KnexT, migrated: boolean) {
		const column = migrated ? "member_messages" : "events";
		const [row, other] = await knex("guilds")
			.orderBy("id")
			.select("autodelete", "custom_commands", `${column} as messages`);
		return {
			autodelete: parsed(row.autodelete),
			customCommands: parsed(row.custom_commands),
			memberMessages: parsed(row.messages),
			otherMessages: parsed(other.messages),
		};
	}
	/** member messages by the `events` column's keys */
	const asEvents = (m: { welcome?: unknown; goodbye?: unknown }) => ({
		...(m.welcome ? { userJoin: m.welcome } : {}),
		...(m.goodbye ? { userLeave: m.goodbye } : {}),
	});

	const OLD_RULES = {
		rules: [
			{ type: "channel", channel: "10", duration: 1000, id: 1 },
			{
				type: "textonly",
				channel: "11",
				duration: 2000,
				disabled: true,
				id: 2,
			},
			{
				type: "user",
				user: "20",
				duration: 3000,
				only_channels: ["12"],
				paused_channels: ["12"],
				id: 3,
			},
			{
				type: "role",
				role: "30",
				duration: 4000,
				apply_roles: { exclude: ["31"], include_only: [] },
				id: 4,
			},
			{ type: "prefix", prefix: "!!", duration: 5000, id: 5 },
			{
				type: "match",
				channels: ["13"],
				users: [],
				roles: ["32"],
				messages: { type: "textonly" },
				duration: 6000,
				id: 6,
			},
			{
				type: "channel",
				channel: "14",
				duration: { type: "autopublish" },
				id: 7,
			},
			{ type: "counting", channel: "15", duration: 1000, id: 8 },
			{
				type: "channel",
				channel: "16",
				duration: { type: "autoreact", reactions: ["👍"] },
				id: 9,
			},
			// never read: left out
			{ type: "channel", channel: "17", duration: 1 },
		],
		nextID: 10,
	};
	const OLD_COMMANDS = {
		rules: { type: "command", text: "Be nice" },
		fancy: { type: "command", text: "Hi", design: [{ type: 10 }] },
		maths: { type: "list", pastebin: "AbCd1234" },
		roles: { type: "sendpanel", guild_command_name: "rp" },
	};
	const mentions = { parse: [], users: ["1"], roles: [] };
	/** each old form of a welcome or goodbye message */
	const OLD_MESSAGES = [
		{
			welcome: {
				action: "message",
				message: "hi",
				channel: "40",
				mentions,
			},
			goodbye: {
				action: "message",
				message: "bye",
				channel: "{SystemMessagesChannel}",
			},
		},
		{
			welcome: { action: "none", kept: { message: "hi" } },
			goodbye: { action: "none" },
		},
	];
	/** a delete rule's parts that the old rules leave empty */
	const parts = {
		users: [],
		roles: [],
		keepRoles: [],
		onlyRoles: [],
		disabled: false,
		pausedIn: [],
	};

	it("up: every autodelete rule in one form, readable custom commands, and member messages without on/off; down: back to forms the old bot reads", async () => {
		const knex = await freshDb();
		await knex.migrate.up({ directory: MIGRATIONS, name: BASELINE });
		await knex("guilds").insert([
			{
				id: "1",
				prefix: "ip!",
				autodelete: JSON.stringify(OLD_RULES),
				custom_commands: JSON.stringify(OLD_COMMANDS),
				events: JSON.stringify(asEvents(OLD_MESSAGES[0]!)),
			},
			{
				id: "2",
				prefix: "ip!",
				events: JSON.stringify(asEvents(OLD_MESSAGES[1]!)),
			},
		]);
		await knex.migrate.up({ directory: MIGRATIONS, name: TYPED_SETTINGS });
		const all = { type: "all" };
		expect(await settings(knex, true)).toEqual({
			autodelete: {
				rules: [
					{
						type: "delete",
						id: 1,
						...parts,
						channels: ["10"],
						messages: all,
						afterMs: 1000,
					},
					{
						type: "delete",
						id: 2,
						...parts,
						channels: ["11"],
						messages: { type: "chat" },
						afterMs: 2000,
						disabled: true,
					},
					{
						type: "delete",
						id: 3,
						...parts,
						channels: ["12"],
						users: ["20"],
						messages: all,
						afterMs: 3000,
						pausedIn: ["12"],
					},
					{
						type: "delete",
						id: 4,
						...parts,
						channels: [],
						roles: ["30"],
						messages: all,
						afterMs: 4000,
						keepRoles: ["31"],
					},
					{
						type: "delete",
						id: 5,
						...parts,
						channels: [],
						messages: { type: "prefix", prefixes: ["!!"] },
						afterMs: 5000,
					},
					{
						type: "delete",
						id: 6,
						...parts,
						channels: ["13"],
						roles: ["32"],
						messages: { type: "chat" },
						afterMs: 6000,
					},
					{ type: "publish", id: 7, channel: "14", disabled: false },
					{ type: "inert", id: 8, stored: OLD_RULES.rules[7] },
					{ type: "inert", id: 9, stored: OLD_RULES.rules[8] },
				],
				nextId: 10,
			},
			customCommands: {
				rules: { type: "reply", text: "Be nice" },
				fancy: { type: "reply", text: "Hi", design: [{ type: 10 }] },
				maths: { type: "quotes", pasteId: "AbCd1234" },
				roles: { type: "panel", panelName: "rp" },
			},
			memberMessages: {
				welcome: { message: "hi", channel: "40", mentions },
				goodbye: { message: "bye", inSystemChannel: true },
			},
			otherMessages: { welcome: { message: "hi" } },
		});

		await knex.migrate.down({
			directory: MIGRATIONS,
			name: TYPED_SETTINGS,
		});
		const match = (id: number, more: object) => ({
			type: "match",
			channels: [],
			users: [],
			roles: [],
			messages: all,
			id,
			...more,
		});
		expect(await settings(knex, false)).toEqual({
			autodelete: {
				rules: [
					match(1, { channels: ["10"], duration: 1000 }),
					match(2, {
						channels: ["11"],
						messages: { type: "textonly" },
						duration: 2000,
						disabled: true,
					}),
					match(3, {
						channels: ["12"],
						users: ["20"],
						duration: 3000,
						paused_channels: ["12"],
					}),
					match(4, {
						roles: ["30"],
						duration: 4000,
						apply_roles: { exclude: ["31"], include_only: [] },
					}),
					match(5, {
						messages: { type: "prefix", prefixes: ["!!"] },
						duration: 5000,
					}),
					match(6, {
						channels: ["13"],
						roles: ["32"],
						messages: { type: "textonly" },
						duration: 6000,
					}),
					OLD_RULES.rules[6],
					OLD_RULES.rules[7],
					OLD_RULES.rules[8],
				],
				nextID: 10,
			},
			customCommands: OLD_COMMANDS,
			memberMessages: asEvents(OLD_MESSAGES[0]!),
			// an off message without a text has nothing to keep
			otherMessages: asEvents({ welcome: OLD_MESSAGES[1]!.welcome }),
		});
	});
});

const EXACT_CHANNELS = "20261220100000_autodelete_exact_channels.js";

describe(EXACT_CHANNELS, () => {
	const autodelete = async (knex: KnexT) => {
		const [row] = await knex("guilds")
			.where({ id: "1" })
			.select("autodelete");
		return parsed(row.autodelete);
	};

	it("up: the old commands' rules keep to their channels and a rule that waits over a year goes; down: the threads again", async () => {
		const knex = await freshDb();
		await knex.migrate.up({ directory: MIGRATIONS, name: BASELINE });
		// as the old commands stored them
		await knex("guilds").insert({
			id: "1",
			prefix: "ip!",
			autodelete: JSON.stringify({
				rules: [
					{ type: "channel", channel: "10", duration: 1000, id: 1 },
					{ type: "textonly", channel: "11", duration: 2000, id: 2 },
					{ type: "prefix", prefix: "!!", duration: 3000, id: 3 },
					{ type: "channel", channel: "12", duration: 1e15, id: 4 },
					{
						type: "channel",
						channel: "13",
						duration: { type: "autopublish" },
						id: 5,
					},
				],
				nextID: 6,
			}),
		});
		for (const name of later) {
			await knex.migrate.up({ directory: MIGRATIONS, name });
			if (name === EXACT_CHANNELS) break;
		}
		const rule = (id: number, more: object) => ({
			type: "delete",
			id,
			channels: [],
			users: [],
			roles: [],
			messages: { type: "all" },
			keepRoles: [],
			onlyRoles: [],
			disabled: false,
			pausedIn: [],
			...more,
		});
		const up = [
			rule(1, { channels: ["10"], afterMs: 1000, exactChannels: true }),
			rule(2, {
				channels: ["11"],
				messages: { type: "chat" },
				afterMs: 2000,
				exactChannels: true,
			}),
			// every channel: nothing to keep it to
			rule(3, {
				messages: { type: "prefix", prefixes: ["!!"] },
				afterMs: 3000,
			}),
			{ type: "publish", id: 5, channel: "13", disabled: false },
		];
		expect(await autodelete(knex)).toEqual({ rules: up, nextId: 6 });

		await knex.migrate.down({
			directory: MIGRATIONS,
			name: EXACT_CHANNELS,
		});
		expect(await autodelete(knex)).toEqual({
			rules: up.map((r) => {
				const { exactChannels: _, ...rest } = r as {
					exactChannels?: boolean;
				};
				return rest;
			}),
			nextId: 6,
		});
	});
});
