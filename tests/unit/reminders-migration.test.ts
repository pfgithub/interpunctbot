// migrations/20261211150000_reminders_feature_events.js: stored reminders move from the old
// { kind: "send_pm" } shape to the fun feature's timed event, and back. On SQLite, and on
// Postgres too when TEST_PG_URL is set.

import { createRequire } from "node:module";
import path from "node:path";
import knexFactory, { type Knex } from "knex";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, upTo } from "./migrate-to";

const require_ = createRequire(import.meta.url);
const MIGRATION = "20261211150000_reminders_feature_events.js";
const migration = require_(path.join(MIGRATIONS, MIGRATION)) as {
	up(knex: Knex): Promise<void>;
	down(knex: Knex): Promise<void>;
};

const GUILD = "1234567890123456789"; // more digits than a JS number keeps

async function withDb(
	dialect: "sqlite" | "pg",
	fn: (knex: Knex) => Promise<void>,
): Promise<void> {
	const pgUrl = process.env.TEST_PG_URL;
	const name = `ipbot_migration_${process.pid}_${Date.now()}`;
	let admin: Knex | undefined;
	let knex: Knex;
	if (dialect === "pg") {
		admin = knexFactory({ client: "pg", connection: pgUrl });
		await admin.raw(`CREATE DATABASE "${name}"`);
		const url = new URL(pgUrl!);
		url.pathname = "/" + name;
		knex = knexFactory({ client: "pg", connection: url.toString() });
	} else {
		knex = knexFactory({
			client: "better-sqlite3",
			connection: { filename: ":memory:" },
			useNullAsDefault: true,
		});
	}
	try {
		await knex.migrate.latest(upTo(MIGRATION));
		await fn(knex);
	} finally {
		await knex.destroy();
		if (admin) {
			await admin.raw(`DROP DATABASE "${name}"`);
			await admin.destroy();
		}
	}
}

const events = async (knex: Knex) =>
	(
		await knex("timed_events_at2")
			.select("event", "search", "time")
			.orderBy("id")
	).map((r: { event: unknown; search: string; time: unknown }) => ({
		event: typeof r.event === "string" ? parse(r.event) : r.event,
		search: r.search,
		time: Number(r.time),
	}));

function parse(json: string): unknown {
	try {
		return JSON.parse(json);
	} catch {
		return json;
	}
}

const dialects: ("sqlite" | "pg")[] = process.env.TEST_PG_URL
	? ["sqlite", "pg"]
	: ["sqlite"];

describe.each(dialects)("reminders migration (%s)", (dialect) => {
	it("rewrites old reminders as the feature's events and back, nothing else", async () => {
		await withDb(dialect, async (knex) => {
			const row = (event: unknown, search: string) => ({
				for_guild: GUILD,
				time: 2_000_000_000_000,
				event: JSON.stringify(event),
				completed: false,
				status: "NEW",
				search,
			});
			const reminder = {
				kind: "send_pm",
				user_id: "42",
				message: 'Reminder: "send_pm"\n> hi',
			};
			const autodelete = {
				kind: "delete_message",
				channel_id: "5",
				message_id: "6",
			};
			await knex("timed_events_at2").insert([
				row(reminder, "REMINDME:42"),
				row(autodelete, "AUTODELETE:6"),
			]);
			// Postgres's json column refuses a corrupted event; SQLite keeps one
			const broken = '"send_pm" but not json{';
			if (dialect === "sqlite")
				await knex("timed_events_at2").insert({
					...row({}, "BROKEN"),
					event: broken,
				});
			const T = 2_000_000_000_000;
			const corrupted =
				dialect === "sqlite"
					? [{ event: broken, search: "BROKEN", time: T }]
					: [];
			await migration.up(knex);
			expect(await events(knex)).toEqual([
				{
					event: {
						kind: "feature",
						event: "send_pm",
						guild: GUILD,
						data: { user_id: "42", message: reminder.message },
					},
					search: "REMINDME:42",
					time: T,
				},
				{ event: autodelete, search: "AUTODELETE:6", time: T },
				...corrupted,
			]);
			await migration.down(knex);
			expect(await events(knex)).toEqual([
				{ event: reminder, search: "REMINDME:42", time: T },
				{ event: autodelete, search: "AUTODELETE:6", time: T },
				...corrupted,
			]);
		});
	});
});
