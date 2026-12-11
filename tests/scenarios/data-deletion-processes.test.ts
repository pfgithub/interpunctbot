import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import { shardOf, snowflake } from "../harness/fake-discord";

// Data deletion (src/guildDeletion.ts) with the production layout: two bot processes behind
// the launcher. The guilds here are on shard 1 (process 1), which records the removal and
// runs its delayed check; after a restart, the pending deletions are checked by process 0
// (the startup sweep), which doesn't have the guild in its cache and asks Discord.
//
// Timers run 120× faster: the 10-minute delay takes 5 s.
const SCALE = 120;
const CHECK = "GET /guilds/:guild_id";

describe("data deletion with two bot processes", () => {
	const t = useBot({ shards: 2, botProcesses: 2, timerScale: SCALE });
	const line = (text: string, id: string) =>
		new RegExp(
			`${text.replace(/[[\]]/g, "\\$&")}[^\\n]* guild=${id}(\\s|$)`,
			"m",
		);

	/** A guild on shard 1 with data: its settings row (made by a command) and a stored event. */
	async function seed() {
		let id: string;
		do id = snowflake();
		while (shardOf(id, 2) !== 1);
		const guild = t.discord.createGuild({ id });
		const channel = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		await t.bot.waitForOutput(line("[guild] joined", id));
		const start = t.discord.mark();
		t.discord.userSends(channel, guild.owner, "ip!set prefix !");
		await t.discord.waitForBotMessage(channel, { after: start });
		await t.bot.query(
			"insert into timed_events_at2 (for_guild, time, event, completed, status) values (?, ?, '{}', ?, 'NEW')",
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
				"select count(*) as n from timed_events_at2 where for_guild = ?",
			),
			pending: await n(
				"select count(*) as n from guild_deletions where guild_id = ?",
			),
		};
	}
	const KEPT = { settings: 1, events: 1, pending: 0 };

	/** Hold Discord's answer to the bot's membership check until the returned function runs. */
	function holdCheck(): () => void {
		let release!: () => void;
		t.discord.heldResponses.set(
			CHECK,
			new Promise<void>((r) => (release = r)),
		);
		return release;
	}
	async function checkAsked(id: string) {
		await vi.waitFor(
			() =>
				expect(
					t.discord
						.callsSince(0)
						.some(
							(c) =>
								c.route === CHECK && c.params.guild_id === id,
						),
				).toBe(true),
			{ timeout: 15_000, interval: 20 },
		);
	}

	it("a removal the database couldn't record is retried until it is", async () => {
		const guild = await seed();
		await t.bot.query(
			"alter table guild_deletions rename to guild_deletions_away",
		);
		try {
			t.discord.botRemovedFromGuild(guild);
			await t.bot.waitForOutput(
				line("[guild] could not schedule data deletion", guild.id),
			);
		} finally {
			await t.bot.query(
				"alter table guild_deletions_away rename to guild_deletions",
			);
		}
		// retried (every 1 bot-minute at first), then deleted after the delay as usual
		await t.bot.waitForOutput(
			line("[guild] left, data deletion scheduled", guild.id),
		);
		await t.bot.waitForOutput(line("[guild] deleted data", guild.id));
		expect(await stored(guild.id)).toEqual({
			settings: 0,
			events: 0,
			pending: 0,
		});
	}, 30_000);

	it("a re-invite while the delayed check asks Discord keeps the data", async () => {
		const guild = await seed();
		t.discord.botRemovedFromGuild(guild);
		await t.bot.waitForOutput(
			line("[guild] left, data deletion scheduled", guild.id),
		);
		const release = holdCheck();
		// Discord has answered "not a member" (held back), and the bot is invited again
		await checkAsked(guild.id);
		t.discord.botRejoinsGuild(guild);
		await t.bot.waitForOutput(
			line("[guild] rejoined, data deletion canceled", guild.id),
		);
		release();
		// the check's answer is stale: nothing is deleted
		await t.bot.waitForOutput(
			line("[guild] canceled or rescheduled during the check", guild.id),
		);
		expect(await stored(guild.id)).toEqual(KEPT);
		expect(t.bot.output()).not.toMatch(
			line("[guild] deleted data", guild.id),
		);
	}, 30_000);

	it("after process 0 deletes a guild's data, a re-invite starts from the default settings in process 1", async () => {
		const guild = await seed(); // prefix "!", cached by process 1
		const channel = guild.channels[0]!;
		const member = guild.owner;
		let start = t.discord.mark();
		t.discord.userSends(channel, member, "!help");
		await t.discord.waitForBotMessage(channel, { after: start });

		t.discord.botRemovedFromGuild(guild);
		await t.bot.waitForOutput(
			line("[guild] left, data deletion scheduled", guild.id),
		);
		// process 1's own check won't match the row any more; process 0's sweep (every
		// 30 s here) processes it, as it does a pending deletion whose check failed before
		await t.bot.query(
			"update guild_deletions set delete_after = ? where guild_id = ?",
			[Date.now() - 1000, guild.id],
		);
		await t.bot.waitForOutput(
			line("[guild] deleted data", guild.id),
			45_000,
		);
		expect((await stored(guild.id)).settings).toBe(0);

		const from = t.bot.output().length;
		t.discord.botRejoinsGuild(guild);
		await t.bot.waitForOutput(
			line("[guild] joined", guild.id),
			20_000,
			from,
		);
		// process 1 dropped its cache: the deleted prefix "!" is gone, the default works.
		// The shard's messages are handled in order, so a reply to "!help" would come first.
		start = t.discord.mark();
		t.discord.userSends(channel, member, "!help");
		t.discord.userSends(channel, member, "ip!help");
		await t.discord.waitForBotMessage(channel, { after: start });
		await new Promise((r) => setTimeout(r, 300));
		const replies = t.discord.callsSince(
			start,
			(c) =>
				c.route === "POST /channels/:channel_id/messages" &&
				c.params.channel_id === channel.id,
		);
		expect(replies).toHaveLength(1);
		// the answer to "ip!help": help names the prefix in use ("`!help start`" if the
		// cached "!" had answered, and then "ip!help" wouldn't have been)
		expect(replies[0]!.body.content).toContain("`ip!help start`");
	}, 90_000);

	it("a re-invite while process 0 checks a pending deletion after a restart keeps the data", async () => {
		const guild = await seed();
		t.discord.botRemovedFromGuild(guild);
		await t.bot.waitForOutput(
			line("[guild] left, data deletion scheduled", guild.id),
		);
		const release = holdCheck();
		// both processes restart; process 0's startup sweep takes over the pending deletion
		await t.bot.restart();
		await checkAsked(guild.id);
		t.discord.botRejoinsGuild(guild);
		await t.bot.waitForOutput(
			line("[guild] rejoined, data deletion canceled", guild.id),
		);
		release();
		// the check's answer is stale: nothing is deleted
		await t.bot.waitForOutput(
			line("[guild] canceled or rescheduled during the check", guild.id),
		);
		expect(await stored(guild.id)).toEqual(KEPT);
		expect(t.bot.output()).not.toMatch(
			line("[guild] deleted data", guild.id),
		);
	}, 60_000);
});
