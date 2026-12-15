import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { bodyText } from "../harness/panels";
import { setUpTickets } from "../harness/tickets";

// Ticket logs (an HTML log uploaded on close, opened through interpunct.info/viewticket) are
// discontinued: Discord's attachment links expire, so the viewer couldn't load them. Servers
// that set them up before keep the opened/closed notices in their logs channel, but nothing
// is uploaded any more. Their config can't be created through the /ticket panel, so it is
// seeded before the bot starts (with a delete time of a second, which the old bot allowed);
// the panel then sets up the category and posts the button.
const GUILD = "900000000000000001";
const LOGS = "900000000000000002";
const UPLOADS = "900000000000000003";
// a second server whose old logs channel the bot can no longer see
const GUILD_HIDDEN = "900000000000000011";
const LOGS_HIDDEN = "900000000000000012";

describe("tickets: servers with the old ticket logs", () => {
	const t = useBot({
		async beforeStart(query) {
			await query(
				"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
				[
					GUILD,
					JSON.stringify({
						main: {
							logs: { pretty: LOGS, uploads_2: UPLOADS },
							joinmsg: "Hi",
							deletetime: 1000,
						},
					}),
				],
			);
			await query(
				"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
				[
					GUILD_HIDDEN,
					JSON.stringify({
						main: {
							logs: {
								pretty: LOGS_HIDDEN,
								uploads_2: LOGS_HIDDEN,
							},
							deletetime: 1000,
						},
					}),
				],
			);
		},
	});

	it("keep the opened/closed notices; nothing is uploaded, and the close notice has no log link", async () => {
		const guild = t.discord.createGuild({ id: GUILD });
		const config = guild.addChannel("config");
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: 1024n },
				{ id: botRole.id, type: 0, allow: 1024n, deny: 0n },
			],
		});
		const logs = guild.addChannel("ticket-logs", { id: LOGS });
		const uploads = guild.addChannel("uploads", { id: UPLOADS });
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		const posted = await setUpTickets(
			t.discord,
			config,
			guild.owner,
			category,
		);
		let start = t.discord.mark();
		t.discord.clickButton(posted.button, member, posted.customId);
		const opened = await t.discord.waitForBotMessage(logs, {
			after: start,
		});
		expect(t.discord.redact(opened.body.embeds)).toMatchObject([
			{ description: "Created ticket" },
		]);
		const channel = t.discord.channelNamed(guild, "ticket-" + member.id)!;
		await t.discord.waitForBotMessage(channel, { after: start });
		await t.discord.waitForCall(
			(c) =>
				c.route.startsWith(
					"PUT /channels/:channel_id/messages/:message_id/reactions",
				) &&
				c.params.channel_id === channel.id &&
				c.params.emoji === "📬",
			{ after: start },
		);
		t.discord.userSends(channel, member, "hello");
		await new Promise((r) => setTimeout(r, 200));

		// close: the notice, without a log link; nothing posted to the uploads channel
		start = t.discord.mark();
		t.discord.userReacts(
			t.discord.botMessagesIn(channel)[0]!,
			guild.owner,
			"🗑️",
		);
		const closed = await t.discord.waitForBotMessage(logs, {
			after: start,
		});
		expect(t.discord.redact(closed.body.embeds)).toMatchObject([
			{ description: "Closed by <@<user:owner>>" },
		]);
		await t.discord.waitForCall(
			(c) =>
				c.route === "DELETE /channels/:channel_id" &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
		expect(
			t.discord.callsSince(
				start,
				(c) => c.params?.channel_id === uploads.id,
			),
		).toEqual([]);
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
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: 1024n },
				{ id: botRole.id, type: 0, allow: 1024n, deny: 0n },
			],
		});
		const logs = guild.addChannel("ticket-logs", {
			id: LOGS_HIDDEN,
			overwrites: [{ id: botRole.id, type: 0, allow: 0n, deny: 1024n }],
		});
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		const posted = await setUpTickets(
			t.discord,
			config,
			guild.owner,
			category,
		);
		let start = t.discord.mark();
		t.discord.clickButton(posted.button, member, posted.customId);
		await t.discord.waitForCall(
			(c) => c.route === "POST /guilds/:guild_id/channels",
			{ after: start },
		);
		const channel = t.discord.channelNamed(guild, "ticket-" + member.id)!;
		await t.discord.waitForCall(
			(c) =>
				c.route.startsWith(
					"PUT /channels/:channel_id/messages/:message_id/reactions",
				) &&
				c.params.channel_id === channel.id &&
				c.params.emoji === "📬",
			{ after: start },
		);
		t.discord.userSends(channel, member, "hello");
		await new Promise((r) => setTimeout(r, 200));

		// close: the channel is still deleted, and no error is shown in the ticket
		start = t.discord.mark();
		t.discord.userReacts(
			t.discord.botMessagesIn(channel)[0]!,
			guild.owner,
			"🗑️",
		);
		await t.discord.waitForCall(
			(c) =>
				c.route === "DELETE /channels/:channel_id" &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
		expect(
			t.discord
				.botMessagesIn(channel)
				.map((m) => bodyText(m))
				.join("\n"),
		).not.toMatch(/error/i);
		expect(t.discord.botMessagesIn(logs)).toEqual([]);
	});
});
