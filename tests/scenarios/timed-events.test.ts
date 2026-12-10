// timed_events_at2 maintenance: the pending-events partial index and the periodic purge
// of completed rows. Timers run 60× faster (the purge first runs 5 bot-minutes after
// startup, so 5 s here); kept in its own file because the scale applies to the whole bot.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";

const DAY = 24 * 60 * 60 * 1000;

describe("timed events maintenance", () => {
	const t = useBot({ timerScale: 60 });

	it("has a partial index on pending events", async () => {
		const rows = process.env.TEST_PG_URL
			? await t.bot.query<{ sql: string }>("select indexdef as sql from pg_indexes where indexname = 'idx_timed_events_at2_pending'")
			: await t.bot.query<{ sql: string }>("select sql from sqlite_master where type = 'index' and name = 'idx_timed_events_at2_pending'");
		expect(rows).toHaveLength(1);
		expect(rows[0].sql).toMatch(/ON (public\.)?timed_events_at2 .*\(("time"|time)\) WHERE \(?completed = false\)?$/);
	});

	it("purges completed events older than 7 days, keeps the rest", async () => {
		const now = Date.now();
		const ins = (search: string, time: number, completed: boolean) => t.bot.query(
			"insert into timed_events_at2 (for_guild, time, event, completed, status, search) values (?, ?, ?, ?, ?, ?)",
			["1", time, JSON.stringify({ kind: "corrupted" }), completed, completed ? "SUCCESS" : "NEW", search]);
		await ins("old-done", now - 8 * DAY, true);
		await ins("old-done-2", now - 30 * DAY, true);
		await ins("recent-done", now - 6 * DAY, true);
		await ins("canceled-future", now + 30 * DAY, true);
		await ins("pending", now + 30 * DAY, false);

		const remaining = async () => (await t.bot.query<{ search: string }>(
			"select search from timed_events_at2 order by search")).map(r => r.search);
		const deadline = Date.now() + 20_000;
		while ((await remaining()).includes("old-done") && Date.now() < deadline) {
			await new Promise(r => setTimeout(r, 200));
		}
		expect(await remaining()).toEqual(["canceled-future", "pending", "recent-done"]);
		expect(t.bot.output()).toContain("[TEat2] purged 2 completed timed events");
	});
});
