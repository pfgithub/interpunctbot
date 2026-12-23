// timed_events (src/jobs/timed-events.ts): events due in 60 s or more are
// stored and survive a restart; the scheduler claims due events in batches; cancellation;
// the pending-events partial index and the periodic purge of completed rows.
// Timers run 300× faster (the purge first runs 5 bot-minutes after startup, so 1 s here;
// the scheduler polls every 30 bot-seconds, 0.1 s here); kept in its own file because the
// scale applies to the whole bot. Date.now() isn't scaled, so "a day later" is simulated by
// moving the stored event's time.

import { describe, expect, it } from "vitest";
import { storedDeleteRule } from "../harness/features/autodelete";
import { useBot } from "../harness/bot";
import type { FakeMessage } from "../../sim/fake-discord";
import { sleep } from "../../src/lib/sleep";
import { ROUTES } from "../../sim/fake-discord/route-names";
import { textOf } from "../harness/layout";

const DAY = 24 * 60 * 60 * 1000;

describe("timed events maintenance", () => {
	const t = useBot({
		timerScale: 300,
		// for the purge test: completed and pending rows of various ages
		beforeStart: async (query) => {
			const now = Date.now();
			for (const [key, time, completed] of [
				["old-done", now - 8 * DAY, true],
				["old-done-2", now - 30 * DAY, true],
				["recent-done", now - 6 * DAY, true],
				["canceled-future", now + 30 * DAY, true],
				["pending", now + 30 * DAY, false],
			] as const)
				await query(
					"insert into timed_events (guild_id, due_at, event, completed, status, key) values (?, ?, ?, ?, ?, ?)",
					[
						"1",
						time,
						JSON.stringify({ kind: "corrupted" }),
						completed,
						completed ? "SUCCESS" : "NEW",
						"PURGE:" + key,
					],
				);
		},
	});

	it("has a partial index on pending events", async () => {
		const rows = process.env.TEST_PG_URL
			? await t.bot.query<{ sql: string }>(
					"select indexdef as sql from pg_indexes where indexname = 'idx_timed_events_pending'",
				)
			: await t.bot.query<{ sql: string }>(
					"select sql from sqlite_master where type = 'index' and name = 'idx_timed_events_pending'",
				);
		expect(rows).toHaveLength(1);
		expect(rows[0]!.sql).toMatch(
			/ON (public\.)?timed_events .*\(("due_at"|due_at)\) WHERE \(?completed = false\)?$/,
		);
	});

	it("a stored event's guild is read back exactly (guild_id is text)", async () => {
		await t.bot.query(
			"insert into timed_events (guild_id, due_at, event, completed, key) values (?, ?, ?, ?, ?)",
			[
				"1234567890123456789",
				String(Date.now() + DAY),
				"{}",
				false,
				"GUILD_ID_TEST",
			],
		);
		const row = (
			await t.bot.query<{ guild_id: unknown }>(
				"select guild_id from timed_events where key = ?",
				["GUILD_ID_TEST"],
			)
		)[0]!;
		expect(row.guild_id).toBe("1234567890123456789");
		await t.bot.query("delete from timed_events where key = ?", [
			"GUILD_ID_TEST",
		]);
	});

	it("purges completed events older than 7 days, keeps the rest", async () => {
		// the rows were stored before the bot started (beforeStart), so the first purge,
		// 5 bot-minutes after startup, sees them all; the line is logged after its delete
		await t.bot.waitForEvent({ event: "timedEventsPurged", count: 2 });
		const remaining = (
			await t.bot.query<{ key: string }>(
				"select key from timed_events where key like 'PURGE:%' order by key",
			)
		).map((r) => r.key);
		expect(remaining).toEqual([
			"PURGE:canceled-future",
			"PURGE:pending",
			"PURGE:recent-done",
		]);
	});

	// ------------------------------------------------------------ durable events

	/**
	 * A guild with #auto; `autodelete` (ms) seeds a rule deleting #auto's messages after
	 * that long (rules are set up in the autodelete panel, autodelete*.test.ts).
	 */
	async function setup(autodelete?: number) {
		const guild = t.discord.createGuild();
		const config = guild.addChannel("config");
		const auto = guild.addChannel("auto");
		const member = guild.addUser("member");
		if (autodelete !== undefined)
			await t.bot.query(
				"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
				[
					guild.id,
					JSON.stringify({
						rules: [
							storedDeleteRule(1, autodelete, {
								channels: [auto.id],
							}),
						],
						nextId: 2,
					}),
				],
			);
		t.discord.deliverGuild(guild);
		return { guild, config, auto, member, owner: guild.owner };
	}
	async function say(
		channel: Awaited<ReturnType<typeof setup>>["config"],
		user: Awaited<ReturnType<typeof setup>>["owner"],
		text: string,
	) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		return (await t.discord.waitForBotMessage(channel, { after: start }))
			.body.content as string;
	}
	type Row = {
		id: number;
		due_at: string | number;
		completed: unknown;
		status: string;
	};
	/** The rows with `key`; a key ending in % is a prefix (a member's reminders: REMINDME:<id>:%). */
	async function rowsFor(key: string): Promise<Row[]> {
		return await t.bot.query<Row>(
			`select id, due_at, completed, status from timed_events where key ${key.endsWith("%") ? "like" : "="} ?`,
			[key],
		);
	}
	/** Wait until `key` has a stored row (the bot inserts it after handling the message). */
	async function storedRow(key: string): Promise<Row> {
		const deadline = Date.now() + 5000;
		for (;;) {
			const rows = await rowsFor(key);
			if (rows.length > 0) return rows[0]!;
			if (Date.now() > deadline)
				throw new Error("no timed event stored for " + key);
			await sleep(50);
		}
	}
	const deletesOf = (msg: FakeMessage) =>
		t.discord.calls.filter(
			(c) =>
				c.route === ROUTES.deleteMessage && c.params.message === msg.id,
		);

	it("events under 60 s stay in memory, longer ones are stored", async () => {
		const s = await setup(30_000);
		const msg = t.discord.userSends(s.auto, s.member, "short-lived");
		// handled, autodelete's hook (which queued the delete) included
		await t.discord.barrier(s.auto);
		expect(await rowsFor("AUTODELETE:" + msg.id)).toEqual([]);
		// 30 bot-seconds = 0.5 s
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteMessage && c.params.message === msg.id,
			{ timeout: 5000 },
		);

		await say(s.config, s.owner, `ip!remindme 1m later`);
		const row = await storedRow(`REMINDME:${s.owner.id}:%`);
		expect(row.status).toBe("NEW");
	});

	it("a 1-day autodelete and a 1-day reminder survive a restart", async () => {
		const s = await setup(DAY);
		const msg = t.discord.userSends(s.auto, s.member, "delete me tomorrow");
		const before = Date.now();
		const ad = await storedRow("AUTODELETE:" + msg.id);
		expect(Number(ad.due_at) - before).toBeGreaterThan(DAY - 60_000);
		await say(s.config, s.member, "ip!remindme 1d stretch");
		const rm = await storedRow(`REMINDME:${s.member.id}:%`);
		expect(Number(rm.due_at) - before).toBeGreaterThan(DAY - 60_000);

		// the bot restarts; while it is down, the autodelete becomes due (a day passes)
		expect(deletesOf(msg)).toHaveLength(0);
		const start = t.discord.mark();
		await t.bot.restart(async () => {
			await t.bot.query(
				"update timed_events set due_at = ? where id = ?",
				[Date.now() - 1000, ad.id],
			);
		});
		// overdue at startup: runs right away
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteMessage && c.params.message === msg.id,
			{ after: start, timeout: 5000 },
		);
		expect(msg.deleted).toBe(true);

		// the reminder becomes due while the new process runs: its scheduler finds it on a poll
		await sleep(300);
		expect(await rowsFor(`REMINDME:${s.member.id}:%`)).toHaveLength(1);
		await t.bot.query("update timed_events set due_at = ? where id = ?", [
			Date.now() + 500,
			rm.id,
		]);
		const dm = t.discord.dmChannelFor(s.member);
		const sent = await t.discord.waitForBotMessage(dm, {
			after: start,
			timeout: 5000,
		});
		expect(textOf(t.discord.redact(sent.body))).toMatch(
			/^## ⏰ Reminder\n> stretch\n-# You set it <t:\d+:R> in <#<channel:config>>\.$/,
		);

		// done rows are deleted right away
		await sleep(300);
		expect(await rowsFor("AUTODELETE:" + msg.id)).toEqual([]);
		expect(await rowsFor(`REMINDME:${s.member.id}:%`)).toEqual([]);
	}, 60_000);

	it("a reminder that was due while the bot was offline says it is late", async () => {
		const s = await setup();
		await say(s.config, s.member, "ip!remindme 2h hydrate");
		const rm = await storedRow(`REMINDME:${s.member.id}:%`);
		const start = t.discord.mark();
		await t.bot.restart(async () => {
			await t.bot.query(
				"update timed_events set due_at = ? where id = ?",
				[Date.now() - 60 * 60 * 1000, rm.id],
			);
		});
		const sent = await t.discord.waitForBotMessage(
			t.discord.dmChannelFor(s.member),
			{ after: start, timeout: 5000 },
		);
		expect(
			textOf(t.discord.redact(sent.body)).replace(
				/<t:\d+:R>/g,
				"<t:TIME:R>",
			),
		).toMatch(
			/\n> hydrate\n-# You set it <t:TIME:R> in <#<channel:config>>\.\n-# Sent late\. This reminder was due <t:TIME:R>, while inter·punct was offline\.$/,
		);
	}, 60_000);

	it("canceling (pinning the message) before it is due: never runs", async () => {
		const s = await setup(2 * 60_000);
		const msg = t.discord.userSends(s.auto, s.member, "pin me");
		const row = await storedRow("AUTODELETE:" + msg.id);
		t.discord.userPins(msg, s.owner);
		const deadline = Date.now() + 5000;
		while (
			(await rowsFor("AUTODELETE:" + msg.id))[0]!.status !== "CANCELED" &&
			Date.now() < deadline
		)
			await sleep(50);
		expect((await rowsFor("AUTODELETE:" + msg.id))[0]!.status).toBe(
			"CANCELED",
		);
		// now due: the scheduler skips it
		await t.bot.query("update timed_events set due_at = ? where id = ?", [
			Date.now() - 1000,
			row.id,
		]);
		await sleep(1500); // three polls
		expect(deletesOf(msg)).toEqual([]);
		expect(msg.deleted).toBe(false);
	}, 30_000);

	it("a burst of 1,000 due events is claimed in a few queries", async () => {
		const s = await setup();
		const N = 1000;
		const now = Date.now() - 1000;
		const values: (string | number | boolean)[] = [];
		const tuples: string[] = [];
		for (let i = 0; i < N; i++) {
			// messages that don't exist: Discord answers 10008, an expected result
			tuples.push("(?, ?, ?, ?, ?, ?)");
			values.push(
				s.guild.id,
				now - i,
				JSON.stringify({
					kind: "delete_message",
					channel_id: s.auto.id,
					message_id: String(900000000000000000n + BigInt(i)),
				}),
				false,
				"NEW",
				"BURST:" + i,
			);
		}
		const mark = t.bot.events().length;
		const start = t.discord.mark();
		// one statement, so the scheduler sees all of them at once
		await t.bot.query(
			"insert into timed_events (guild_id, due_at, event, completed, status, key) values " +
				tuples.join(", "),
			values,
		);
		// the run that took the burst: a poll just before it may run another test's leftovers
		const ran = await t.bot.waitForEvent(
			{ event: "timedEventsRan", count: N },
			{ timeout: 30_000, from: mark },
		);
		// 500 + 500 + an empty one
		expect(
			ran.event === "timedEventsRan" && ran.claims,
		).toBeLessThanOrEqual(3);
		const deletes = t.discord.callsSince(
			start,
			(c) =>
				c.route === ROUTES.deleteMessage &&
				c.params.channel === s.auto.id,
		);
		expect(deletes).toHaveLength(N);
		const left = (
			await t.bot.query<{ n: number | string }>(
				"select count(*) as n from timed_events where key like 'BURST:%'",
			)
		)[0]!;
		expect(Number(left.n)).toBe(0);
		// none reported as errors (the message being gone is expected)
		expect(
			await t.bot.query(
				"select id from error_reports where guild_id = ?",
				[s.guild.id],
			),
		).toEqual([]);
	}, 60_000);

	it("a stored event's times are stored as integers (ms)", async () => {
		const s = await setup(10 * 60_000);
		const msg = t.discord.userSends(s.auto, s.member, "deleted later");
		const row = await storedRow("AUTODELETE:" + msg.id);
		const sqlite = !process.env.TEST_PG_URL;
		const typeOf = (column: string) =>
			sqlite ? `typeof(${column})` : `pg_typeof(${column})::text`;
		const [types] = await t.bot.query<{ due: string; created: string }>(
			`select ${typeOf("due_at")} as due, ${typeOf("created_at")} as created from timed_events where id = ?`,
			[row.id],
		);
		const kind = sqlite ? "integer" : "bigint";
		expect(types).toEqual({ due: kind, created: kind });
		expect(Number(row.due_at)).toBeGreaterThan(Date.now());
	});
});
