import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { idOf, textOf } from "../harness/layout";
import { Panel } from "../harness/features/panels";
import { Perm } from "../../sim/fake-discord";
import {
	addTicketCategory,
	pressTicketButton,
	setUpTickets,
} from "../harness/features/tickets";
import { ROUTES } from "../../sim/fake-discord/route-names";
import { sleep } from "../../src/lib/sleep";

// Ticket logs (an HTML log uploaded on close, opened through interpunct.info/viewticket) are
// discontinued: Discord's attachment links expire, so the viewer couldn't load them. Servers
// that set them up before keep the opened/closed notices in their logs channel, but nothing
// is uploaded any more. Their config can't be created through the /ticket panel, so it is
// seeded before the guild arrives (with a delete time of a second, which the old bot allowed);
// the panel then sets up the category and posts the button.
const GUILD = "900000000000000001";
const LOGS = "900000000000000002";
// a second server whose old logs channel the bot can no longer see
const GUILD_HIDDEN = "900000000000000011";
const LOGS_HIDDEN = "900000000000000012";
// a third server, which stops its logs in the panel
const GUILD_STOP = "900000000000000021";
const LOGS_STOP = "900000000000000022";

describe("tickets: servers with the old ticket logs", () => {
	const t = useBot({
		async seed(query) {
			await query(
				"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
				[
					GUILD,
					JSON.stringify({
						logsChannel: LOGS,
						welcome: "Hi",
						deleteAfter: 1000,
					}),
				],
			);
			await query(
				"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
				[
					GUILD_STOP,
					JSON.stringify({
						logsChannel: LOGS_STOP,
						deleteAfter: 60_000,
					}),
				],
			);
			await query(
				"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
				[
					GUILD_HIDDEN,
					JSON.stringify({
						logsChannel: LOGS_HIDDEN,
						deleteAfter: 1000,
					}),
				],
			);
		},
	});

	it("keep a line when a ticket opens and closes; nothing is uploaded", async () => {
		const guild = t.discord.createGuild({ id: GUILD });
		const config = guild.addChannel("config");
		const category = addTicketCategory(guild);
		const logs = guild.addChannel("ticket-logs", { id: LOGS });
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		const posted = await setUpTickets(
			t.discord,
			config,
			guild.owner,
			category,
		);
		const opening = await pressTicketButton(t.discord, posted, member);
		let start = opening.start;
		const { channel } = opening;
		const opened = await t.discord.waitForBotMessage(logs, {
			after: start,
		});
		expect(
			t.discord.redact({
				content: opened.body.content,
				allowed_mentions: opened.body.allowed_mentions,
			}),
		).toEqual({
			content:
				"🎫 <@<user:member>> opened a ticket: <#<channel:ticket-user:member>>.",
			allowed_mentions: { parse: [], users: [], roles: [] },
		});
		// silent: nobody needs a notification for each line
		expect(opened.body.flags! & 4096).toBe(4096);
		t.discord.userSends(channel, member, "hello");
		await t.discord.barrier(channel);

		// close: the notice, without a log link; no file uploaded anywhere
		start = t.discord.mark();
		t.discord.userReacts(
			t.discord.botMessagesIn(channel)[0]!,
			guild.owner,
			"🗑️",
		);
		const closed = await t.discord.waitForBotMessage(logs, {
			after: start,
		});
		expect(t.discord.redact(closed.body.content)).toBe(
			"🔒 <@<user:member>>'s ticket was closed by <@<user:owner>>.",
		);
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
		expect(
			t.discord.callsSince(
				start,
				(c) => (c.body?._files?.length ?? 0) > 0,
			),
		).toEqual([]);
	});

	it("a logs channel the bot can't see doesn't stop tickets from opening or closing", async () => {
		const guild = t.discord.createGuild({ id: GUILD_HIDDEN });
		const config = guild.addChannel("config");
		const botRole = guild.botRole;
		const category = addTicketCategory(guild);
		const logs = guild.addChannel("ticket-logs", {
			id: LOGS_HIDDEN,
			overwrites: [
				{ id: botRole.id, type: 0, allow: 0n, deny: Perm.ViewChannel },
			],
		});
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		const posted = await setUpTickets(
			t.discord,
			config,
			guild.owner,
			category,
		);
		const { channel } = await pressTicketButton(t.discord, posted, member);
		t.discord.userSends(channel, member, "hello");
		await t.discord.barrier(channel);

		// close: the channel is still deleted, and no error is shown in the ticket
		const start = t.discord.mark();
		t.discord.userReacts(
			t.discord.botMessagesIn(channel)[0]!,
			guild.owner,
			"🗑️",
		);
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
		expect(
			t.discord
				.botMessagesIn(channel)
				.map((m) => textOf(m))
				.join("\n"),
		).not.toMatch(/error/i);
		expect(t.discord.botMessagesIn(logs)).toEqual([]);
	});

	it("a line when a ticket is reopened; the panel shows the logs channel, and Stop the logs turns it off until Turn logs back on", async () => {
		const guild = t.discord.createGuild({ id: GUILD_STOP });
		const config = guild.addChannel("config");
		const category = addTicketCategory(guild);
		const logs = guild.addChannel("ticket-logs", { id: LOGS_STOP });
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		const posted = await setUpTickets(
			t.discord,
			config,
			guild.owner,
			category,
		);
		const { panel } = posted;
		// closed with Close, then reopened from the notice
		const { channel, header } = await pressTicketButton(
			t.discord,
			posted,
			member,
		);
		let start = t.discord.mark();
		t.discord.clickButton(header, guild.owner, idOf(header, "Close"));
		await t.discord.waitForBotMessage(logs, { after: start });
		start = t.discord.mark();
		const notice = new Panel(
			t.discord,
			t.discord.botMessagesIn(channel).at(-1)!,
			member,
		);
		await notice.press("Reopen");
		const reopened = await t.discord.waitForBotMessage(logs, {
			after: start,
		});
		expect(t.discord.redact(reopened.body.content)).toBe(
			"🔓 <@<user:member>>'s ticket was reopened by <@<user:member>>.",
		);

		expect(panel.text).toContain(
			"\n-# <#" +
				logs.id +
				"> gets a line when a ticket opens, closes or is reopened.",
		);
		await panel.press("Stop the logs");
		expect(panel.text).toContain(
			"\n-# <#" +
				logs.id +
				"> no longer gets a line when a ticket opens or closes.",
		);
		start = t.discord.mark();
		const other = guild.addUser("other");
		await pressTicketButton(t.discord, posted, other);
		await sleep(300);
		expect(
			t.discord.callsSince(start, (c) => c.params.channel === logs.id),
		).toEqual([]);
		await panel.press("Turn logs back on");
		expect(panel.button("Stop the logs")).toBeDefined();
	});
});
