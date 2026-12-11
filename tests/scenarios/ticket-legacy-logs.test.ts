import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";

// Ticket logs (an HTML log uploaded on close, opened through interpunct.info/viewticket) are
// discontinued: Discord's attachment links expire, so the viewer couldn't load them. Servers
// that set them up before keep the opened/closed notices in their logs channel, but nothing
// is uploaded any more. Their config can't be created through `ticket logs` now, so it is
// seeded before the bot starts.
const GUILD = "900000000000000001";
const LOGS = "900000000000000002";
const UPLOADS = "900000000000000003";
// a second server whose old logs channel the bot can no longer see (the notice used to
// fail and abort the whole close)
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
						main: { logs: { pretty: LOGS, uploads_2: UPLOADS } },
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
						},
					}),
				],
			);
		},
	});

	it("keep the opened/closed notices; nothing is uploaded, and the close notice has no log link", async () => {
		const guild = t.discord.createGuild({ id: GUILD });
		const config = guild.addChannel("config");
		const requests = guild.addChannel("rank-requests");
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		guild.addChannel("TICKETS", {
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
		const invitation = t.discord.userSends(
			requests,
			guild.owner,
			"React 📬 to open a ticket.",
		);

		for (const c of [
			"ip!ticket category TICKETS",
			`ip!ticket invitation https://discord.com/channels/${guild.id}/${requests.id}/${invitation.id}`,
			"ip!ticket welcome Hi",
			"ip!ticket deletetime 1s",
		]) {
			const start = t.discord.mark();
			t.discord.userSends(config, guild.owner, c);
			const reply = await t.discord.waitForBotMessage(config, {
				after: start,
			});
			expect(reply.body.content, c).toMatch(/<:success:/);
		}

		// open: the notice in the logs channel
		let start = t.discord.mark();
		t.discord.userReacts(invitation, member, "📬");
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
		const requests = guild.addChannel("rank-requests");
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		guild.addChannel("TICKETS", {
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
		const invitation = t.discord.userSends(
			requests,
			guild.owner,
			"React 📬 to open a ticket.",
		);
		for (const c of [
			"ip!ticket category TICKETS",
			`ip!ticket invitation https://discord.com/channels/${guild.id}/${requests.id}/${invitation.id}`,
			"ip!ticket deletetime 1s",
		]) {
			const start = t.discord.mark();
			t.discord.userSends(config, guild.owner, c);
			const reply = await t.discord.waitForBotMessage(config, {
				after: start,
			});
			expect(reply.body.content, c).toMatch(/<:success:/);
		}

		// open: the ticket is set up completely (header reactions included)
		let start = t.discord.mark();
		t.discord.userReacts(invitation, member, "📬");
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
				.map((m) => m.content)
				.join("\n"),
		).not.toMatch(/error/i);
		expect(t.discord.botMessagesIn(logs)).toEqual([]);
	});
});
