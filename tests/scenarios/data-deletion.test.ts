import { describe, expect, it, vi } from "vitest";
import { openDb, useBot } from "../harness/bot";

// Privacy policy promise: when the bot is removed from a server, that server's data is
// deleted (Database.deleteAllData). Not right away (src/db/guild-deletion.ts): after 10
// minutes, and only if Discord's REST API confirms the bot isn't in the server; a rejoin
// cancels it, and pending deletions survive a restart. A Discord outage deletes nothing.
//
// Timers run 120× faster: the 10-minute delay takes 5 s.
const SCALE = 120;
const DELAY_MS = (10 * 60 * 1000) / SCALE;
// servers removed while the bot was down (rows seeded before it starts)
const GONE_DUE = "700000000000000001"; // due: deleted at startup
const GONE_SOON = "700000000000000002"; // due 3 s after startup: deleted by a timer, not the hourly sweep

describe("data deletion when the bot leaves a server", () => {
	const t = useBot({
		timerScale: SCALE,
		beforeStart: async (query) => {
			for (const [id, at] of [
				[GONE_DUE, Date.now() - 1000],
				[GONE_SOON, Date.now() + 3000],
			] as const) {
				await query("insert into guilds (id, prefix) values (?, '!')", [
					id,
				]);
				await query(
					"insert into guild_deletions (guild_id, delete_after) values (?, ?)",
					[id, at],
				);
			}
		},
	});
	const DAY = 24 * 60 * 60 * 1000;
	const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

	async function seed() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		// a settings row, created through the bot (any command makes one)
		const start = t.discord.mark();
		t.discord.userSends(general, guild.owner, "ip!help");
		await t.discord.waitForBotMessage(general, { after: start });
		const panel = (owner: string) =>
			t.bot.query(
				"insert into panels (owner_id, name, created_by, last_updated, data) values (?, 'p', ?, ?, '{}')",
				[owner, member.id, Date.now()],
			);
		await panel(guild.id); // server panel
		await panel(member.id); // the member's own panel
		await t.bot.query(
			"insert into timed_events (guild_id, due_at, event, completed, status) values (?, ?, '{}', ?, 'NEW')",
			[guild.id, Date.now() + 20 * DAY, false],
		);
		await t.bot.query(
			"insert into error_reports (guild_id, fingerprint, source, message, stack, context, count, first_seen, last_seen) values (?, 'f', 's', 'm', '', '{}', 1, ?, ?)",
			[guild.id, Date.now(), Date.now()],
		);
		return { guild, member, channel: general };
	}

	async function counts(guildId: string, memberId: string) {
		const n = async (sql: string, id: string) =>
			Number(
				(await t.bot.query<{ n: number | string }>(sql, [id]))[0]!.n,
			);
		return {
			guilds: await n(
				"select count(*) as n from guilds where id = ?",
				guildId,
			),
			serverPanels: await n(
				"select count(*) as n from panels where owner_id = ?",
				guildId,
			),
			personalPanels: await n(
				"select count(*) as n from panels where owner_id = ?",
				memberId,
			),
			timedEvents: await n(
				"select count(*) as n from timed_events where guild_id = ?",
				guildId,
			),
			errorReports: await n(
				"select count(*) as n from error_reports where guild_id = ?",
				guildId,
			),
		};
	}

	const pending = async (guildId: string) =>
		Number(
			(
				await t.bot.query<{ n: number | string }>(
					"select count(*) as n from guild_deletions where guild_id = ?",
					[guildId],
				)
			)[0]!.n,
		);
	const ALL = {
		guilds: 1,
		serverPanels: 1,
		personalPanels: 1,
		timedEvents: 1,
		errorReports: 1,
	};

	it("removing the bot deletes the server's data after the delay, not members' own panels or other servers", async () => {
		const a = await seed();
		const b = await seed();
		expect(await counts(a.guild.id, a.member.id)).toEqual(ALL);

		const removedAt = Date.now();
		t.discord.botRemovedFromGuild(a.guild);
		await t.bot.waitForOutput(
			new RegExp(
				`\\[guild\\] left, data deletion scheduled guild=${a.guild.id}`,
			),
		);
		// nothing is deleted yet; the deletion is pending
		expect(await counts(a.guild.id, a.member.id)).toEqual(ALL);
		expect(await pending(a.guild.id)).toBe(1);

		await t.bot.waitForOutput(
			new RegExp(`\\[guild\\] deleted data guild=${a.guild.id}`),
			15_000,
		);
		expect(Date.now() - removedAt).toBeGreaterThanOrEqual(DELAY_MS * 0.9);
		expect(await counts(a.guild.id, a.member.id)).toEqual({
			guilds: 0,
			serverPanels: 0,
			personalPanels: 1,
			timedEvents: 0,
			errorReports: 0,
		});
		expect(await pending(a.guild.id)).toBe(0);
		// it asked Discord first
		expect(
			t.discord
				.callsSince(0)
				.some(
					(c) =>
						c.route === "GET /guilds/:guild_id" &&
						c.params.guild_id === a.guild.id,
				),
		).toBe(true);
		// the other server is untouched
		expect(await counts(b.guild.id, b.member.id)).toEqual(ALL);
	}, 30_000);

	it("rejoining before the delay cancels the deletion", async () => {
		const a = await seed();
		t.discord.botRemovedFromGuild(a.guild);
		await t.bot.waitForOutput(
			new RegExp(
				`\\[guild\\] left, data deletion scheduled guild=${a.guild.id}`,
			),
		);
		// Under load the bot may handle the rejoin only after the 5 s delay. Its check then
		// waits for this answer, so the rejoin still finds the pending row and cancels it.
		const answer = t.discord.heldResponses.hold("GET /guilds/:guild_id");
		t.discord.botRejoinsGuild(a.guild);
		await t.bot.waitForOutput(
			new RegExp(
				`\\[guild\\] rejoined, data deletion canceled guild=${a.guild.id}`,
			),
		);
		answer();
		expect(await pending(a.guild.id)).toBe(0);
		await sleep(DELAY_MS * 1.5);
		expect(await counts(a.guild.id, a.member.id)).toEqual(ALL);
		expect(t.bot.output()).not.toContain(
			`deleted data guild=${a.guild.id}`,
		);
	}, 30_000);

	// Postgres only: the bot's insert of the removal waits on a row lock (another transaction
	// has an uncommitted row for the same guild) while its other queries run on other
	// connections. SQLite runs the bot's queries one at a time, in order.
	it.skipIf(!process.env.TEST_PG_URL)(
		"a rejoin while the removal is still being recorded cancels it",
		async () => {
			const a = await seed();
			const db = openDb(t.bot);
			try {
				const trx = await db.transaction();
				await trx("guild_deletions").insert({
					guild_id: a.guild.id,
					delete_after: 0,
				});
				t.discord.botRemovedFromGuild(a.guild);
				// the bot's insert is waiting for this transaction
				await vi.waitFor(async () => {
					const row = (
						await t.bot.query<{ n: number | string }>(
							"select count(*) as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
						)
					)[0]!;
					expect(Number(row.n)).toBe(1);
				});
				t.discord.botRejoinsGuild(a.guild);
				// a command on the guild's shard: the GUILD_CREATE before it has been handled
				const start = t.discord.mark();
				t.discord.userSends(a.channel, a.member, "ip!help");
				await t.discord.waitForBotMessage(a.channel, { after: start });
				await trx.rollback();
			} finally {
				await db.destroy();
			}
			await t.bot.waitForOutput(
				new RegExp(
					`\\[guild\\] rejoined, data deletion canceled guild=${a.guild.id}`,
				),
			);
			expect(await pending(a.guild.id)).toBe(0);
			await sleep(DELAY_MS * 1.5);
			expect(t.bot.output()).not.toContain(
				`still a member, data deletion canceled guild=${a.guild.id}`,
			);
			expect(await counts(a.guild.id, a.member.id)).toEqual(ALL);
		},
		30_000,
	);

	it("a removal Discord's REST API doesn't confirm deletes nothing", async () => {
		const a = await seed();
		t.discord.spuriousGuildDelete(a.guild);
		await t.bot.waitForOutput(
			new RegExp(
				`\\[guild\\] still a member, data deletion canceled guild=${a.guild.id}`,
			),
			15_000,
		);
		expect(await counts(a.guild.id, a.member.id)).toEqual(ALL);
		expect(await pending(a.guild.id)).toBe(0);
	}, 30_000);

	it("pending deletions survive a restart", async () => {
		await t.bot.waitForOutput(
			new RegExp(`\\[guild\\] deleted data guild=${GONE_DUE}`),
			15_000,
		);
		await t.bot.waitForOutput(
			new RegExp(`\\[guild\\] deleted data guild=${GONE_SOON}`),
			15_000,
		);
		for (const id of [GONE_DUE, GONE_SOON]) {
			expect(
				await t.bot.query("select id from guilds where id = ?", [id]),
			).toEqual([]);
			expect(await pending(id)).toBe(0);
		}
	}, 30_000);

	it("a removal while the bot is down is found at startup and deleted", async () => {
		const a = await seed();
		const from = t.bot.output().length;
		// Discord sends no GUILD_DELETE for it after the restart: the guild is just missing
		// from READY
		await t.bot.restart(async () => {
			t.discord.botRemovedFromGuild(a.guild);
		});
		await t.bot.waitForOutput(
			new RegExp(
				`\\[guild\\] not in READY, data deletion scheduled guild=${a.guild.id}`,
			),
			15_000,
			from,
		);
		expect(await pending(a.guild.id)).toBe(1);
		// after the usual delay and check
		await t.bot.waitForOutput(
			new RegExp(`\\[guild\\] deleted data guild=${a.guild.id}`),
			15_000,
			from,
		);
		expect(await counts(a.guild.id, a.member.id)).toEqual({
			guilds: 0,
			serverPanels: 0,
			personalPanels: 1,
			timedEvents: 0,
			errorReports: 0,
		});
		expect(await pending(a.guild.id)).toBe(0);
	}, 90_000);

	it("a removal during a gateway gap that ends in a fresh READY is recorded and deleted", async () => {
		const a = await seed();
		const from = t.bot.output().length;
		// Discord sends no GUILD_DELETE for it: the shard's new READY just lacks the guild
		t.discord.botRemovedDuringGap(a.guild);
		await t.bot.waitForOutput(
			new RegExp(
				`\\[guild\\] left, data deletion scheduled guild=${a.guild.id}`,
			),
			15_000,
			from,
		);
		await t.bot.waitForOutput(
			new RegExp(`\\[guild\\] deleted data guild=${a.guild.id}`),
			15_000,
			from,
		);
		expect(await counts(a.guild.id, a.member.id)).toEqual({
			guilds: 0,
			serverPanels: 0,
			personalPanels: 1,
			timedEvents: 0,
			errorReports: 0,
		});
		expect(await pending(a.guild.id)).toBe(0);
	}, 30_000);

	it("a guild unavailable across a gateway gap is still a member", async () => {
		const a = await seed();
		const from = t.discord.identifies.length;
		t.discord.guildOutage(a.guild);
		t.discord.dropGateway();
		await vi.waitFor(
			() => expect(t.discord.identifies.length).toBeGreaterThan(from),
			{ timeout: 15_000 },
		);
		await sleep(DELAY_MS * 1.5);
		expect(await counts(a.guild.id, a.member.id)).toEqual(ALL);
		expect(await pending(a.guild.id)).toBe(0);
		expect(t.bot.output()).not.toContain(
			`left, data deletion scheduled guild=${a.guild.id}`,
		);
	}, 30_000);

	it("a Discord outage (guild unavailable) deletes nothing", async () => {
		const a = await seed();
		t.discord.guildOutage(a.guild);
		await sleep(DELAY_MS * 1.5);
		expect(await counts(a.guild.id, a.member.id)).toEqual(ALL);
		expect(await pending(a.guild.id)).toBe(0);
		expect(t.bot.output()).not.toContain(
			`left, data deletion scheduled guild=${a.guild.id}`,
		);
	}, 30_000);
});
