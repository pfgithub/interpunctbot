// timed_events_at2 (src/fancy/lib/TimedEventsAt2.ts): events due in 60 s or more are
// stored and survive a restart; the scheduler claims due events in batches; cancellation;
// the pending-events partial index and the periodic purge of completed rows.
// Timers run 60× faster (the purge first runs 5 bot-minutes after startup, so 5 s here;
// the scheduler polls every 30 bot-seconds, 0.5 s here); kept in its own file because the
// scale applies to the whole bot. Date.now() isn't scaled, so "a day later" is simulated by
// moving the stored event's time.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import type { FakeMessage } from "../harness/fake-discord";

const DAY = 24 * 60 * 60 * 1000;

describe("timed events maintenance", () => {
	const t = useBot({ timerScale: 60 });

	it("has a partial index on pending events", async () => {
		const rows = process.env.TEST_PG_URL
			? await t.bot.query<{ sql: string }>(
					"select indexdef as sql from pg_indexes where indexname = 'idx_timed_events_at2_pending'",
				)
			: await t.bot.query<{ sql: string }>(
					"select sql from sqlite_master where type = 'index' and name = 'idx_timed_events_at2_pending'",
				);
		expect(rows).toHaveLength(1);
		expect(rows[0].sql).toMatch(
			/ON (public\.)?timed_events_at2 .*\(("time"|time)\) WHERE \(?completed = false\)?$/,
		);
	});

	it("KNOWN BUG: SQLite reads a stored event's guild back as a number that can't hold it", async () => {
		await t.bot.query(
			"insert into timed_events_at2 (for_guild, time, event, completed, search) values (?, ?, ?, ?, ?)",
			[
				"1234567890123456789",
				String(Date.now() + DAY),
				"{}",
				false,
				"GUILD_ID_TEST",
			],
		);
		const [row] = await t.bot.query<{ for_guild: unknown }>(
			"select for_guild from timed_events_at2 where search = ?",
			["GUILD_ID_TEST"],
		);
		// Postgres reads bigints as strings
		expect(row.for_guild).toBe(
			process.env.TEST_PG_URL
				? "1234567890123456789"
				: 1234567890123456800,
		);
		await t.bot.query("delete from timed_events_at2 where search = ?", [
			"GUILD_ID_TEST",
		]);
	});

	it("purges completed events older than 7 days, keeps the rest", async () => {
		const now = Date.now();
		const ins = (search: string, time: number, completed: boolean) =>
			t.bot.query(
				"insert into timed_events_at2 (for_guild, time, event, completed, status, search) values (?, ?, ?, ?, ?, ?)",
				[
					"1",
					time,
					JSON.stringify({ kind: "corrupted" }),
					completed,
					completed ? "SUCCESS" : "NEW",
					search,
				],
			);
		await ins("old-done", now - 8 * DAY, true);
		await ins("old-done-2", now - 30 * DAY, true);
		await ins("recent-done", now - 6 * DAY, true);
		await ins("canceled-future", now + 30 * DAY, true);
		await ins("pending", now + 30 * DAY, false);

		const remaining = async () =>
			(
				await t.bot.query<{ search: string }>(
					"select search from timed_events_at2 order by search",
				)
			).map((r) => r.search);
		const deadline = Date.now() + 20_000;
		while (
			(await remaining()).includes("old-done") &&
			Date.now() < deadline
		) {
			await new Promise((r) => setTimeout(r, 200));
		}
		expect(await remaining()).toEqual([
			"canceled-future",
			"pending",
			"recent-done",
		]);
		expect(t.bot.output()).toContain(
			"[TEat2] purged 2 completed timed events",
		);
	});

	// ------------------------------------------------------------ durable events

	const DELETE_ROUTE = "DELETE /channels/:channel_id/messages/:message_id";
	const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

	function setup() {
		const guild = t.discord.createGuild();
		const config = guild.addChannel("config");
		const auto = guild.addChannel("auto");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, config, auto, member, owner: guild.owner };
	}
	async function say(
		channel: ReturnType<typeof setup>["config"],
		user: ReturnType<typeof setup>["owner"],
		text: string,
	) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		return (await t.discord.waitForBotMessage(channel, { after: start }))
			.body.content as string;
	}
	type Row = {
		id: number;
		time: string | number;
		completed: unknown;
		status: string;
	};
	async function rowsFor(search: string): Promise<Row[]> {
		return await t.bot.query<Row>(
			"select id, time, completed, status from timed_events_at2 where search = ?",
			[search],
		);
	}
	/** Wait until `search` has a stored row (the bot inserts it after handling the message). */
	async function storedRow(search: string): Promise<Row> {
		const deadline = Date.now() + 5000;
		for (;;) {
			const rows = await rowsFor(search);
			if (rows.length > 0) return rows[0];
			if (Date.now() > deadline)
				throw new Error("no timed event stored for " + search);
			await sleep(50);
		}
	}
	const deletesOf = (msg: FakeMessage) =>
		t.discord.calls.filter(
			(c) => c.route === DELETE_ROUTE && c.params.message_id === msg.id,
		);

	it("events under 60 s stay in memory, longer ones are stored", async () => {
		const s = setup();
		await say(
			s.config,
			s.owner,
			`ip!autodelete add 30s channel <#${s.auto.id}>`,
		);
		const msg = t.discord.userSends(s.auto, s.member, "short-lived");
		await sleep(300);
		expect(await rowsFor("AUTODELETE:" + msg.id)).toEqual([]);
		// 30 bot-seconds = 0.5 s
		await t.discord.waitForCall(
			(c) => c.route === DELETE_ROUTE && c.params.message_id === msg.id,
			{ timeout: 5000 },
		);

		await say(s.config, s.owner, `ip!remindme 1m later`);
		const row = await storedRow("REMINDME:" + s.owner.id);
		expect(row.status).toBe("NEW");
	});

	it("a 1-day autodelete and a 1-day reminder survive a restart", async () => {
		const s = setup();
		await say(
			s.config,
			s.owner,
			`ip!autodelete add 1d channel <#${s.auto.id}>`,
		);
		const msg = t.discord.userSends(s.auto, s.member, "delete me tomorrow");
		const before = Date.now();
		const ad = await storedRow("AUTODELETE:" + msg.id);
		expect(Number(ad.time) - before).toBeGreaterThan(DAY - 60_000);
		await say(s.config, s.member, "ip!remindme 1d stretch");
		const rm = await storedRow("REMINDME:" + s.member.id);
		expect(Number(rm.time) - before).toBeGreaterThan(DAY - 60_000);

		// the bot restarts; while it is down, the autodelete becomes due (a day passes)
		expect(deletesOf(msg)).toHaveLength(0);
		const start = t.discord.mark();
		await t.bot.restart(async () => {
			await t.bot.query(
				"update timed_events_at2 set time = ? where id = ?",
				[Date.now() - 1000, ad.id],
			);
		});
		// overdue at startup: runs right away
		await t.discord.waitForCall(
			(c) => c.route === DELETE_ROUTE && c.params.message_id === msg.id,
			{ after: start, timeout: 5000 },
		);
		expect(msg.deleted).toBe(true);

		// the reminder becomes due while the new process runs: its scheduler finds it on a poll
		await sleep(300);
		expect(await rowsFor("REMINDME:" + s.member.id)).toHaveLength(1);
		await t.bot.query("update timed_events_at2 set time = ? where id = ?", [
			Date.now() + 500,
			rm.id,
		]);
		const dm = t.discord.dmChannelFor(s.member);
		const sent = await t.discord.waitForBotMessage(dm, {
			after: start,
			timeout: 5000,
		});
		expect(t.discord.redact(sent.body.content)).toMatch(
			/^Reminder: .*\n> stretch$/,
		);

		// done rows are deleted right away
		await sleep(300);
		expect(await rowsFor("AUTODELETE:" + msg.id)).toEqual([]);
		expect(await rowsFor("REMINDME:" + s.member.id)).toEqual([]);
	}, 60_000);

	it("a reminder that was due while the bot was offline says it is late", async () => {
		const s = setup();
		await say(s.config, s.member, "ip!remindme 2h hydrate");
		const rm = await storedRow("REMINDME:" + s.member.id);
		const start = t.discord.mark();
		await t.bot.restart(async () => {
			await t.bot.query(
				"update timed_events_at2 set time = ? where id = ?",
				[Date.now() - 60 * 60 * 1000, rm.id],
			);
		});
		const sent = await t.discord.waitForBotMessage(
			t.discord.dmChannelFor(s.member),
			{ after: start, timeout: 5000 },
		);
		expect(
			t.discord
				.redact(sent.body.content)
				.replace(/<t:\d+:R>/, "<t:TIME:R>"),
		).toMatch(
			/\n> hydrate\n-# Sent late: this reminder was due <t:TIME:R>, while the bot was offline\.$/,
		);
	}, 60_000);

	it("canceling (pinning the message) before it is due: never runs", async () => {
		const s = setup();
		await say(
			s.config,
			s.owner,
			`ip!autodelete add 2m channel <#${s.auto.id}>`,
		);
		const msg = t.discord.userSends(s.auto, s.member, "pin me");
		const row = await storedRow("AUTODELETE:" + msg.id);
		t.discord.userPins(msg, s.owner);
		const deadline = Date.now() + 5000;
		while (
			(await rowsFor("AUTODELETE:" + msg.id))[0].status !== "CANCELED" &&
			Date.now() < deadline
		)
			await sleep(50);
		expect((await rowsFor("AUTODELETE:" + msg.id))[0].status).toBe(
			"CANCELED",
		);
		// now due: the scheduler skips it
		await t.bot.query("update timed_events_at2 set time = ? where id = ?", [
			Date.now() - 1000,
			row.id,
		]);
		await sleep(1500); // three polls
		expect(deletesOf(msg)).toEqual([]);
		expect(msg.deleted).toBe(false);
	}, 30_000);

	it("a burst of 1,000 due events is claimed in a few queries", async () => {
		const s = setup();
		const N = 1000;
		const now = Date.now() - 1000;
		const values: unknown[] = [];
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
		const mark = t.bot.output().length;
		const start = t.discord.mark();
		// one statement, so the scheduler sees all of them at once
		await t.bot.query(
			"insert into timed_events_at2 (for_guild, time, event, completed, status, search) values " +
				tuples.join(", "),
			values,
		);
		await t.bot.waitForOutput(
			/\[TEat2\] ran \d+ due timed events, \d+ claims/,
			30_000,
			mark,
		);
		const m = /\[TEat2\] ran (\d+) due timed events, (\d+) claims/.exec(
			t.bot.output().slice(mark),
		)!;
		expect(Number(m[1])).toBe(N);
		expect(Number(m[2])).toBeLessThanOrEqual(3); // 500 + 500 + an empty one
		const deletes = t.discord.callsSince(
			start,
			(c) =>
				c.route === DELETE_ROUTE && c.params.channel_id === s.auto.id,
		);
		expect(deletes).toHaveLength(N);
		const [left] = await t.bot.query<{ n: number | string }>(
			"select count(*) as n from timed_events_at2 where search like 'BURST:%'",
		);
		expect(Number(left.n)).toBe(0);
		// none reported as errors (the message being gone is expected)
		expect(
			await t.bot.query("select id from error_reports where guild = ?", [
				s.guild.id,
			]),
		).toEqual([]);
	}, 60_000);
});
