import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import type { ReceivedEvent } from "../harness/start-bot";
import { shardOf, snowflake } from "../harness/fake-discord";
import { sleep } from "../../src/lib/sleep";

// The startup reconciliation (src/jobs/guild-deletion-reconcile.ts reconcileGuildDeletions): a server the bot
// was removed from while it was down gets no GUILD_DELETE, it is just missing from READY. Each
// bot process, once a shard of its has had READY, schedules a deletion for the servers with
// stored data on that shard that READY didn't list. Here with the production layout: two
// shards, two bot processes (process i has shard i).
//
// Timers run 120× faster: the 10-minute delay takes 5 s, the hourly sweep 30 s.
const SCALE = 120;

/** A server id on `shard` of 2. */
function idOn(shard: number): string {
	let id: string;
	do id = snowflake();
	while (shardOf(id, 2) !== shard);
	return id;
}

/** The reconciliations (one per run: per process, per batch of shards). */
function summaries(
	events: readonly ReceivedEvent[],
): { shards: string; scheduled: number }[] {
	return events.flatMap((e) =>
		e.event === "guildsReconciled"
			? [{ shards: e.shards.join(","), scheduled: e.scheduled }]
			: [],
	);
}

/** The guilds whose deletions were scheduled for `why` (default: missing from READY). */
function scheduled(
	events: readonly ReceivedEvent[],
	why: "notInReady" | "notInReadyDryRun" = "notInReady",
): string[] {
	return events.flatMap((e) =>
		e.event === "guildDataScheduled" && e.why === why ? [e.guild] : [],
	);
}

// The first test checks what the bot did when it started, from rows stored before the
// start (beforeStart), and the later ones build on that run: the tests are steps of one
// bot's life, so they keep their order when tests are shuffled.
describe(
	"startup reconciliation with two bot processes",
	{ shuffle: false },
	() => {
		// stored data of servers the bot is no longer in, from before this start
		const GONE = [idOn(0), idOn(1), idOn(1)];
		const PENDING = idOn(0); // already has a pending deletion: kept as it is
		const PENDING_AT = Date.now() + 24 * 60 * 60 * 1000;
		// the first test's checks with Discord wait until it has looked at the rows
		let releaseCheck = () => {};
		const t = useBot({
			shards: 2,
			botProcesses: 2,
			timerScale: SCALE,
			beforeStart: async (query) => {
				releaseCheck =
					t.discord.heldResponses.hold("GET /guilds/:guild");
				for (const id of [...GONE, PENDING, "0", "not-an-id"])
					await query(
						"insert into guilds (id, prefix) values (?, '!')",
						[id],
					);
				await query(
					"insert into guild_deletions (guild_id, delete_after) values (?, ?)",
					[PENDING, PENDING_AT],
				);
			},
		});
		const pendingAt = async (id: string) =>
			(
				await t.bot.query<{ delete_after: number | string }>(
					"select delete_after from guild_deletions where guild_id = ?",
					[id],
				)
			).map((r) => Number(r.delete_after));

		async function guildWithData(shard: number) {
			const guild = t.discord.createGuild({ id: idOn(shard) });
			guild.addChannel("general");
			// its settings row: the data the reconcile looks for
			await t.bot.query(
				"insert into guilds (id, prefix) values (?, '!')",
				[guild.id],
			);
			t.discord.deliverGuild(guild);
			await t.bot.waitForEvent({ event: "guildJoined", guild: guild.id });
			return guild;
		}

		it("schedules the stored servers missing from READY, each shard once, and deletes them after the check", async () => {
			const out = () => t.bot.events();
			await t.bot.waitForEvent(
				{ event: "guildsReconciled" },
				{ timeout: 15_000, count: 2 },
			);
			for (const id of GONE)
				await t.bot.waitForEvent(
					{
						event: "guildDataScheduled",
						guild: id,
						why: "notInReady",
					},
					{ timeout: 15_000 },
				);
			for (const id of GONE) {
				const [at] = await pendingAt(id);
				// the usual delay (10 minutes; Date.now() isn't scaled), or an hour once the check
				// (held back) has claimed it
				expect(at! - Date.now()).toBeGreaterThan(5 * 60 * 1000);
			}
			// one run per process, for its own shard
			expect(
				summaries(out())
					.map((s) => s.shards + ":" + s.scheduled)
					.sort(),
			).toEqual(["0:1", "1:2"]);
			// a pending deletion keeps its time; ids that aren't snowflakes are left alone
			expect(await pendingAt(PENDING)).toEqual([PENDING_AT]);
			expect(scheduled(out())).not.toContain(PENDING);
			expect(scheduled(out())).not.toContain("0");
			expect(scheduled(out())).not.toContain("not-an-id");
			expect(
				await t.bot.query(
					"select guild_id from guild_deletions where guild_id in ('0', 'not-an-id')",
				),
			).toEqual([]);

			// a small run sets the usual timers: each process checks its own with Discord
			releaseCheck();
			for (const id of GONE)
				await t.bot.waitForEvent(
					{ event: "guildDataDeleted", guild: id },
					{ timeout: 15_000 },
				);
			for (const id of GONE)
				expect(
					await t.bot.query("select id from guilds where id = ?", [
						id,
					]),
				).toEqual([]);
			expect(
				t.discord
					.callsSince(0)
					.filter(
						(c) =>
							c.route === "GET /guilds/:guild" &&
							GONE.includes(c.params.guild!),
					),
			).toHaveLength(3);
		}, 90_000);

		it("never schedules a server the bot is in, available or not; a second start schedules nothing new", async () => {
			const here = [await guildWithData(0), await guildWithData(1)];
			const away = await guildWithData(1);
			t.discord.guildOutage(away);
			const from = t.bot.events().length;
			await t.bot.restart();
			await t.bot.waitForEvent(
				{ event: "guildsReconciled" },
				{ timeout: 15_000, from, count: 2 },
			);
			const out = t.bot.events().slice(from);
			expect(summaries(out).map((s) => s.scheduled)).toEqual([0, 0]);
			for (const g of [...here, away]) {
				expect(scheduled(out)).not.toContain(g.id);
				expect(await pendingAt(g.id)).toEqual([]);
			}
			// a pending deletion from before is still not reset
			expect(await pendingAt(PENDING)).toEqual([PENDING_AT]);
		}, 60_000);

		it("rejoining within the delay cancels the deletion", async () => {
			const guild = await guildWithData(1);
			const from = t.bot.events().length;
			// the delay is 5 s here: on a busy machine the check could come before the rejoin.
			// Holding Discord's answer keeps the data either way (the cancel also wins a running
			// check: data-deletion-processes.test.ts).
			const release = t.discord.heldResponses.hold("GET /guilds/:guild");
			const restarted = t.bot.restart(async () => {
				t.discord.botRemovedFromGuild(guild);
			});
			// (not waitForEvent: it gives up while the old process is gone)
			await vi.waitFor(
				() =>
					expect(scheduled(t.bot.events().slice(from))).toContain(
						guild.id,
					),
				{ timeout: 20_000, interval: 5 },
			);
			t.discord.botRejoinsGuild(guild);
			await restarted;
			await t.bot.waitForEvent(
				{ event: "guildDataKept", guild: guild.id, why: "rejoined" },
				{ timeout: 15_000, from: from },
			);
			expect(await pendingAt(guild.id)).toEqual([]);
			release();
			// past the delay and a sweep: still there
			const swept = t.bot.events().length;
			await t.bot.waitForEvent(
				{ event: "guildDeletionsSwept" },
				{ timeout: 40_000, from: swept },
			);
			expect(
				await t.bot.query("select id from guilds where id = ?", [
					guild.id,
				]),
			).toHaveLength(1);
			expect(
				t.bot
					.events()
					.slice(from)
					.filter(
						(e) =>
							"guild" in e &&
							e.guild === guild.id &&
							e.event === "guildDataDeleted",
					),
			).toEqual([]);
		}, 90_000);

		it("a shard whose READY never comes is not reconciled", async () => {
			const gone = [idOn(0), idOn(1)];
			const from = t.bot.events().length;
			t.discord.withholdReady.add(1);
			try {
				await t.bot.restart(
					async () => {
						for (const id of gone)
							await t.bot.query(
								"insert into guilds (id, prefix) values (?, '!')",
								[id],
							);
					},
					{ ready: false },
				);
				await t.bot.waitForEvent(
					{
						event: "guildDataScheduled",
						guild: gone[0]!,
						why: "notInReady",
					},
					{ timeout: 15_000, from: from },
				);
				await sleep(2000);
				expect(
					t.bot
						.events()
						.slice(from)
						.filter(
							(e) =>
								"guild" in e &&
								e.guild === gone[1]! &&
								e.event === "guildDataScheduled",
						),
				).toEqual([]);
				expect(await pendingAt(gone[1]!)).toEqual([]);
				expect(
					summaries(t.bot.events().slice(from)).map((s) => s.shards),
				).toEqual(["0"]);
			} finally {
				t.discord.withholdReady.clear();
			}
			// once shard 1 has its READY (after the next restart), it is
			const again = t.bot.events().length;
			await t.bot.restart();
			await t.bot.waitForEvent(
				{
					event: "guildDataScheduled",
					guild: gone[1]!,
					why: "notInReady",
				},
				{ timeout: 15_000, from: again },
			);
		}, 90_000);
	},
);

describe("startup reconciliation, dry run", () => {
	// more than one page of ids (500 per query)
	const GONE = Array.from({ length: 1200 }, (_, i) => idOn(i % 2));
	const t = useBot({
		shards: 2,
		botProcesses: 2,
		timerScale: SCALE,
		config: { reconcileRemovedGuilds: "dry-run" },
		beforeStart: async (query) => {
			for (let i = 0; i < GONE.length; i += 200)
				await query(
					"insert into guilds (id, prefix) values " +
						GONE.slice(i, i + 200)
							.map(() => "(?, '!')")
							.join(", "),
					GONE.slice(i, i + 200),
				);
		},
	});

	it("logs every server it would schedule and schedules none", async () => {
		await t.bot.waitForEvent(
			{ event: "guildsReconciled" },
			{ timeout: 30_000, count: 2 },
		);
		const out = t.bot.events();
		expect(
			summaries(out)
				.map((s) => s.shards + ":" + s.scheduled)
				.sort(),
		).toEqual(["0:600", "1:600"]);
		const logged = scheduled(out, "notInReadyDryRun");
		expect(new Set(logged)).toEqual(new Set(GONE));
		expect(logged).toHaveLength(GONE.length);
		expect(scheduled(out)).toEqual([]);
		const rows = await t.bot.query<{ n: number | string }>(
			"select count(*) as n from guild_deletions",
		);
		expect(Number(rows[0]!.n)).toBe(0);
	}, 60_000);
});
