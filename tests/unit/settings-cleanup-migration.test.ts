// migrations/20261214000000_settings_cleanup.js on SQLite: the old settings formats become
// today's, the renamed columns and table keep their rows, and down then up again works.

import knexFactory, { type Knex } from "knex";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS } from "./migrate-to";

const json = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);

describe("the settings cleanup migration", () => {
	let knex: Knex;
	beforeEach(async () => {
		knex = knexFactory({
			client: "better-sqlite3",
			connection: { filename: ":memory:" },
			useNullAsDefault: true,
		});
		await knex.migrate.latest({ directory: MIGRATIONS });
		await knex.migrate.down({ directory: MIGRATIONS });
	});
	afterEach(() => knex.destroy());

	it("converts the old formats and keeps what is already set", async () => {
		await knex("guilds").insert([
			{
				id: "1",
				prefix: "ip!",
				welcome: "hi %s @s",
				goodbye: "bye %s",
				quotes: "abc",
				searchablePastebins: JSON.stringify({
					x: "def",
					y: { type: "command", text: "t" },
				}),
				nameScreening: JSON.stringify(["a", "b"]),
				failedPrecheckMessages: "false",
				unknownCommandMessages: "false",
				funEnabled: "false",
			},
			{
				id: "2",
				prefix: "ip!",
				welcome: "hi",
				events: JSON.stringify({ userJoin: { action: "none" } }),
				searchablePastebins: JSON.stringify({ quote: "q2" }),
				quotes: "old",
				nameScreening: JSON.stringify(["a"]),
				nameScreening2: JSON.stringify(["z"]),
				failedPrecheckMessages: "noone",
				unknownCommandMessages: "admins",
			},
			{ id: "3", prefix: "ip!" },
		]);
		await knex("timed_events_at2").insert({
			for_guild: "1",
			time: 5,
			event: "{}",
			completed: false,
		});
		await knex.migrate.latest({ directory: MIGRATIONS });

		const rows = (await knex("guilds")
			.select("id", "events", "custom_commands", "autoban")
			.orderBy("id")) as Record<string, unknown>[];
		expect(
			rows.map((r) => ({
				id: r.id,
				events: json(r.events),
				custom_commands: json(r.custom_commands),
				autoban: json(r.autoban),
			})),
		).toEqual([
			{
				id: "1",
				events: {
					userJoin: {
						action: "message",
						message: "hi {Name} {Mention}",
						channel: "{SystemMessagesChannel}",
					},
					userLeave: {
						action: "message",
						message: "bye {Name}",
						channel: "{SystemMessagesChannel}",
					},
				},
				custom_commands: {
					x: { type: "list", pastebin: "def" },
					y: { type: "command", text: "t" },
					quote: { type: "list", pastebin: "abc" },
				},
				autoban: ["a", "b"],
			},
			{
				id: "2",
				events: { userJoin: { action: "none" } },
				custom_commands: { quote: { type: "list", pastebin: "q2" } },
				autoban: ["z"],
			},
			{ id: "3", events: null, custom_commands: null, autoban: null },
		]);
		// who sees errors and unknown commands: always, admins or never ("false" meant admins
		// for one and never for the other)
		expect(
			await knex("guilds")
				.select(
					"id",
					"command_errors",
					"unknown_commands",
					"fun_enabled",
				)
				.orderBy("id"),
		).toEqual([
			{
				id: "1",
				command_errors: "admins",
				unknown_commands: "never",
				fun_enabled: "false",
			},
			{
				id: "2",
				command_errors: "never",
				unknown_commands: "admins",
				fun_enabled: null,
			},
			{
				id: "3",
				command_errors: null,
				unknown_commands: null,
				fun_enabled: null,
			},
		]);
		expect(await knex("timed_events").select("for_guild")).toEqual([
			{ for_guild: "1" },
		]);
		for (const table of ["games", "errors", "channels", "messages_per"])
			expect(await knex.schema.hasTable(table)).toBe(false);
		expect(await knex.schema.hasColumn("guilds", "welcome")).toBe(false);
	});

	it("down and up again", async () => {
		await knex("guilds").insert({
			id: "1",
			prefix: "ip!",
			failedPrecheckMessages: "noone",
		});
		await knex.migrate.latest({ directory: MIGRATIONS });
		await knex.migrate.down({ directory: MIGRATIONS });
		expect(await knex("guilds").select("failedPrecheckMessages")).toEqual([
			{ failedPrecheckMessages: "noone" },
		]);
		expect(await knex.schema.hasTable("timed_events_at2")).toBe(true);
		expect(
			await knex.schema.hasColumn("guilds", "searchablePastebins"),
		).toBe(true);
		await knex.migrate.latest({ directory: MIGRATIONS });
		expect(await knex.schema.hasColumn("guilds", "custom_commands")).toBe(
			true,
		);
	});
});
