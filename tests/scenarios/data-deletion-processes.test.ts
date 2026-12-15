import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import { shardOf, snowflake } from "../harness/fake-discord";
import { ROUTES } from "../harness/route-names";

// Data deletion (src/db/guild-deletion.ts) with the production layout: two bot processes behind
// the launcher. The guilds here are on shard 1 (process 1), which records the removal and
// runs its delayed check; after a restart, the pending deletions are checked by process 0
// (the startup sweep), which doesn't have the guild in its cache and asks Discord.
//
// Timers run 120× faster: the 10-minute delay takes 5 s.
const SCALE = 120;

describe("data deletion with two bot processes", () => {
	const t = useBot({ shards: 2, botProcesses: 2, timerScale: SCALE });

	/** A guild on shard 1 with data: its settings row (prefix "!", as /settings stores it) and a stored event. */
	async function seed() {
		let id: string;
		do id = snowflake();
		while (shardOf(id, 2) !== 1);
		const guild = t.discord.createGuild({ id });
		guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		await t.bot.query("insert into guilds (id, prefix) values (?, '!')", [
			id,
		]);
		t.discord.deliverGuild(guild);
		await t.bot.waitForEvent({ event: "guildJoined", guild: id });
		await t.bot.query(
			"insert into timed_events (guild_id, due_at, event, completed, status) values (?, ?, '{}', ?, 'NEW')",
			[id, Date.now() + 24 * 60 * 60 * 1000, false],
		);
		return guild;
	}

	async function stored(id: string) {
		const n = async (sql: string) =>
			Number(
				(await t.bot.query<{ n: number | string }>(sql, [id]))[0]!.n,
			);
		return {
			settings: await n("select count(*) as n from guilds where id = ?"),
			events: await n(
				"select count(*) as n from timed_events where guild_id = ?",
			),
			pending: await n(
				"select count(*) as n from guild_deletions where guild_id = ?",
			),
		};
	}
	const KEPT = { settings: 1, events: 1, pending: 0 };

	/** Hold Discord's answer to the bot's membership check until the returned function runs. */
	function holdCheck(): () => void {
		return t.discord.heldResponses.hold(ROUTES.getGuild);
	}
	async function checkAsked(id: string) {
		await vi.waitFor(
			() =>
				expect(
					t.discord
						.callsSince(0)
						.some(
							(c) =>
								c.route === ROUTES.getGuild &&
								c.params.guild === id,
						),
				).toBe(true),
			{ timeout: 15_000, interval: 20 },
		);
	}

	it("a removal the database couldn't record is retried until it is", async () => {
		t.bot.allowErrorLogs();
		const guild = await seed();
		await t.bot.query(
			"alter table guild_deletions rename to guild_deletions_away",
		);
		try {
			t.discord.botRemovedFromGuild(guild);
			await t.bot.waitForEvent({
				event: "guildDataScheduleFailed",
				guild: guild.id,
			});
		} finally {
			await t.bot.query(
				"alter table guild_deletions_away rename to guild_deletions",
			);
		}
		// retried (every 1 bot-minute at first), then deleted after the delay as usual
		await t.bot.waitForEvent({
			event: "guildDataScheduled",
			guild: guild.id,
			why: "left",
		});
		await t.bot.waitForEvent({
			event: "guildDataDeleted",
			guild: guild.id,
		});
		expect(await stored(guild.id)).toEqual({
			settings: 0,
			events: 0,
			pending: 0,
		});
	}, 30_000);

	it("a re-invite while the delayed check asks Discord keeps the data", async () => {
		const guild = await seed();
		t.discord.botRemovedFromGuild(guild);
		await t.bot.waitForEvent({
			event: "guildDataScheduled",
			guild: guild.id,
			why: "left",
		});
		const release = holdCheck();
		// Discord has answered "not a member" (held back), and the bot is invited again
		await checkAsked(guild.id);
		t.discord.botRejoinsGuild(guild);
		await t.bot.waitForEvent({
			event: "guildDataKept",
			guild: guild.id,
			why: "rejoined",
		});
		release();
		// the check's answer is stale: nothing is deleted
		await t.bot.waitForEvent({
			event: "guildDataKept",
			guild: guild.id,
			why: "changedDuringCheck",
		});
		expect(await stored(guild.id)).toEqual(KEPT);
		expect(
			t.bot
				.events()
				.slice(0)
				.filter(
					(e) =>
						"guild" in e &&
						e.guild === guild.id &&
						e.event === "guildDataDeleted",
				),
		).toEqual([]);
	}, 30_000);

	it("after process 0 deletes a guild's data, a re-invite starts from the default settings in process 1", async () => {
		const guild = await seed(); // prefix "!", cached by process 1
		const channel = guild.channels[0]!;
		const member = guild.owner;
		let start = t.discord.mark();
		t.discord.userSends(channel, member, "!help");
		await t.discord.waitForBotMessage(channel, { after: start });

		t.discord.botRemovedFromGuild(guild);
		await t.bot.waitForEvent({
			event: "guildDataScheduled",
			guild: guild.id,
			why: "left",
		});
		// process 1's own check won't match the row any more; process 0's sweep (every
		// 30 s here) processes it, as it does a pending deletion whose check failed before
		await t.bot.query(
			"update guild_deletions set delete_after = ? where guild_id = ?",
			[Date.now() - 1000, guild.id],
		);
		await t.bot.waitForEvent(
			{ event: "guildDataDeleted", guild: guild.id },
			{ timeout: 45_000 },
		);
		expect((await stored(guild.id)).settings).toBe(0);

		const from = t.bot.events().length;
		t.discord.botRejoinsGuild(guild);
		await t.bot.waitForEvent(
			{ event: "guildJoined", guild: guild.id },
			{ timeout: 20_000, from: from },
		);
		// process 1 dropped its cache: the deleted prefix "!" is gone, the default works.
		// The shard's messages are handled in order, so a reply to "!nosuchcommand" would
		// come first.
		start = t.discord.mark();
		t.discord.userSends(channel, member, "!nosuchcommand");
		t.discord.userSends(channel, member, "ip!nosuchcommand");
		await t.discord.waitForBotMessage(channel, { after: start });
		// both messages are handled, by whichever process has the shard
		await t.discord.barrier(channel);
		const replies = t.discord.callsSince(
			start,
			(c) =>
				c.route === "POST /channels/:channel/messages" &&
				c.params.channel === channel.id,
		);
		expect(replies).toHaveLength(1);
		// the answer to "ip!nosuchcommand": it names the prefix in use ("`!help`" if the
		// cached "!" had answered, and then "ip!nosuchcommand" wouldn't have been)
		expect(replies[0]!.body.content).toContain(
			"I don't know the command `ip!nosuchcommand`. To see the commands, use `ip!help`.",
		);
	}, 90_000);

	it("a re-invite while process 0 checks a pending deletion after a restart keeps the data", async () => {
		const guild = await seed();
		t.discord.botRemovedFromGuild(guild);
		await t.bot.waitForEvent({
			event: "guildDataScheduled",
			guild: guild.id,
			why: "left",
		});
		const release = holdCheck();
		// both processes restart; process 0's startup sweep takes over the pending deletion
		await t.bot.restart();
		await checkAsked(guild.id);
		t.discord.botRejoinsGuild(guild);
		await t.bot.waitForEvent({
			event: "guildDataKept",
			guild: guild.id,
			why: "rejoined",
		});
		release();
		// the check's answer is stale: nothing is deleted
		await t.bot.waitForEvent({
			event: "guildDataKept",
			guild: guild.id,
			why: "changedDuringCheck",
		});
		expect(await stored(guild.id)).toEqual(KEPT);
		expect(
			t.bot
				.events()
				.slice(0)
				.filter(
					(e) =>
						"guild" in e &&
						e.guild === guild.id &&
						e.event === "guildDataDeleted",
				),
		).toEqual([]);
	}, 60_000);
});
