// Tickets with the bot in two processes, as in production: the scheduler (process 0) runs
// every stored timed event, also those of guilds that process 1 holds.

import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import { textOf } from "../harness/layout";
import { Perm, shardOf, snowflake } from "../harness/fake-discord";
import { untimed, waitForBotText } from "../harness/panels";
import { postTicketButton } from "../harness/tickets";
import { sleep } from "../harness/conversation";

const CREATE_CHANNEL = "POST /guilds/:guild/channels";
const DELETE_CHANNEL = "DELETE /channels/:channel";
const POST_MSG = "POST /channels/:channel/messages";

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
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const config = guild.addChannel("config");
		const logs = guild.addChannel("ticket-logs");
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: Perm.ViewChannel },
				{ id: botRole.id, type: 0, allow: Perm.ViewChannel, deny: 0n },
			],
		});
		const member = t.discord.makeUser("member");
		guild.addMember(member);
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
				match: /Statistics/,
			});
			return /\*\*Servers\*\*: (\d+) total/.exec(stats.body.content)?.[1];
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
				c.route === DELETE_CHANNEL && c.params.channel === channel.id,
			{ after: start },
		);
		// the old logs channel gets the close notice, as when the owner process closed it
		const closed = await t.discord.waitForBotMessage(logs, {
			after: start,
		});
		expect(t.discord.redact(closed.body.embeds)).toMatchObject([
			{ description: "Closed by <@<user:member>> for inactivity" },
		]);

		// and process 0 hasn't taken the guild into its cache: the same servers in all
		expect(serversBefore).toBeDefined();
		expect(await servers()).toBe(serversBefore);
	});

	it("🗑️ during the delete delay after a stored autoclose doesn't close the ticket again", async () => {
		const guild = t.discord.createGuild({ id: guildIdOfProcess1() });
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const config = guild.addChannel("config");
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: Perm.ViewChannel },
				{ id: botRole.id, type: 0, allow: Perm.ViewChannel, deny: 0n },
			],
		});
		const member = t.discord.makeUser("member");
		guild.addMember(member);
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
		await t.discord.waitForCall((c) => c.route === CREATE_CHANNEL, {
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
		await waitForBotText(t.discord, channel, {
			after: start,
			match: /^🔒 Closed/,
		});
		// staff press 🗑️ while it waits to be deleted (in process 1)
		t.discord.userReacts(header, guild.owner, "🗑️");
		await sleep(1000);
		expect(
			t.discord
				.callsSince(
					start,
					(c) =>
						c.route === POST_MSG && c.params.channel === channel.id,
				)
				.map((c) => untimed(textOf(c.body))),
		).toEqual([
			"🔒 Closed because nothing was written in it for 10 minutes. This channel is deleted <t:…:R>.",
		]);
	});
});
