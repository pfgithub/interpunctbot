// Tickets with the bot in two processes, as in production: the scheduler (process 0) runs
// every stored timed event, also those of guilds that process 1 holds.

import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import { textOf } from "../harness/layout";
import { shardOf, snowflake } from "../../sim/fake-discord";
import { untimed } from "../harness/features/panels";
import {
	addTicketCategory,
	postTicketButton,
} from "../harness/features/tickets";
import { sleep } from "../../src/lib/sleep";
import { ROUTES } from "../../sim/fake-discord/route-names";

/** A new guild's id whose events go to process 1. */
function guildIdOfProcess1(): string {
	let id: string;
	do id = snowflake();
	while (shardOf(id, 2) !== 1);
	return id;
}

describe("tickets with two bot processes", () => {
	const t = useBot({ shards: 2, botProcesses: 2, timerScale: 100 });

	it("a stored autoclose of a guild on the other process closes the ticket like the timer did", async () => {
		const guild = t.discord.createGuild({ id: guildIdOfProcess1() });
		const config = guild.addChannel("config");
		const logs = guild.addChannel("ticket-logs");
		const category = addTicketCategory(guild);
		const member = guild.addUser("member");
		await t.bot.query(
			"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
			[
				guild.id,
				"ip!",
				JSON.stringify({
					category: category.id,
					welcome: "Hi.",
					autoclose: 10 * 60 * 1000,
					deleteAfter: 1000,
					logsChannel: logs.id,
					dmOnClose: true,
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const { button, customId } = await postTicketButton(
			t.discord,
			config,
			guild.owner,
		);
		let start = t.discord.mark();
		const click = t.discord.clickButton(button, member, customId);
		await t.discord.waitForInteractionResponse(click, { nth: 1 });
		const channel = t.discord.channelNamed(guild, "ticket-" + member.id)!;
		await t.discord.waitForBotMessage(logs, { after: start });

		// ip!stats' server count across the processes
		const servers = async () => {
			const from = t.discord.mark();
			t.discord.userSends(config, guild.owner, "ip!stats");
			const stats = await t.discord.waitForBotMessage(config, {
				after: from,
				matchText: /Statistics/,
			});
			return /\*\*Servers\*\*: (\d+) total/.exec(textOf(stats.body))?.[1];
		};
		const serversBefore = await servers();

		// the ten minutes pass
		start = t.discord.mark();
		await t.bot.query("update timed_events set due_at = ? where key = ?", [
			Date.now() - 1000,
			"TICKET_AUTOCLOSE:" + channel.id,
		]);
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
		// the old logs channel gets the close notice, as when the owner process closed it
		const closed = await t.discord.waitForBotMessage(logs, {
			after: start,
		});
		expect(t.discord.redact(closed.body.content)).toBe(
			"🔒 <@<user:member>>'s ticket closed because nothing was written in it for 10 minutes.",
		);
		// and the member is told, by the server's name, which process 0 fetches as it doesn't hold the guild
		const dm = await t.discord.waitForBotMessage(
			t.discord.dmChannelFor(member),
			{ after: start },
		);
		expect(t.discord.redact(dm.body.content)).toBe(
			"Your ticket on **test guild** closed because nothing was written in it for 10 minutes.",
		);
		// with a link to the Open a ticket button, to open another
		expect(t.discord.redact(dm.body.components)).toMatchObject([
			{
				components: [
					{
						label: "Open another ticket",
						url: expect.stringMatching(
							/^https:\/\/discord\.com\/channels\/<guild:test guild>\/<channel:config>\/<id>$/,
						),
					},
				],
			},
		]);

		// and process 0 hasn't taken the guild into its cache: the same servers in all
		expect(serversBefore).toBeDefined();
		expect(await servers()).toBe(serversBefore);
	});

	it("🗑️ during the delete delay after a stored autoclose doesn't close the ticket again", async () => {
		const guild = t.discord.createGuild({ id: guildIdOfProcess1() });
		const config = guild.addChannel("config");
		const category = addTicketCategory(guild);
		const member = guild.addUser("member");
		const invitation = t.discord.existingMessage(
			config,
			guild.owner,
			"React to open a ticket",
		);
		await t.bot.query(
			"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
			[
				guild.id,
				"ip!",
				JSON.stringify({
					category: category.id,
					invitation: {
						channel: config.id,
						message: invitation.id,
					},
					welcome: "Hi.",
					autoclose: 10 * 60 * 1000,
					deleteAfter: 5 * 60 * 1000,
					dmOnClose: false,
				}),
			],
		);
		t.discord.deliverGuild(guild);
		let start = t.discord.mark();
		t.discord.userReacts(invitation, member, "📬");
		await t.discord.waitForCall((c) => c.route === ROUTES.createChannel, {
			after: start,
		});
		const channel = t.discord.channelNamed(guild, "ticket-" + member.id)!;
		await t.discord.waitForBotMessage(channel, { after: start });
		const header = t.discord.botMessagesIn(channel)[0]!;

		// the ten minutes pass: process 0 closes the ticket
		// the autoclose, and its warning 2.5 minutes before
		const key = "TICKET_AUTOCLOSE:" + channel.id;
		let rows: { id: number }[] = [];
		await vi.waitFor(async () => {
			rows = await t.bot.query<{ id: number }>(
				"select id from timed_events where key = ? order by due_at desc",
				[key],
			);
			expect(rows).toHaveLength(2);
		});
		start = t.discord.mark();
		await t.bot.query("update timed_events set due_at = ? where id = ?", [
			Date.now() - 1000,
			rows[0]!.id,
		]);
		await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /^🔒 Closed/,
		});
		// staff press 🗑️ while it waits to be deleted (in process 1)
		t.discord.userReacts(header, guild.owner, "🗑️");
		await sleep(1000);
		expect(
			t.discord
				.callsSince(
					start,
					(c) =>
						c.route === ROUTES.postMessage &&
						c.params.channel === channel.id,
				)
				.map((c) => untimed(textOf(c.body))),
		).toEqual([
			"🔒 Closed because nothing was written in it for 10 minutes. This channel is deleted <t:…:R>.",
		]);
	});
});
