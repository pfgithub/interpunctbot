// Who a ticket belongs to comes from its channel's topic (src/bot/features/tickets/close.ts,
// topicOwner). A ticket channel whose topic names nobody (edited by hand, or made by hand in
// the ticket category) still gets its messages copied to the transcripts channel.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";

describe("ticket owner", () => {
	const t = useBot();

	it("a ticket whose topic names no one is transcribed as a ticket with no owner", async () => {
		const guild = t.discord.createGuild();
		const category = guild.addChannel("TICKETS", { type: 4 });
		const ticket = guild.addChannel("ticket-by-hand", {
			parent_id: category.id,
			topic: "made by hand",
		});
		const transcripts = guild.addChannel("transcripts");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		await t.bot.query(
			"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					category: category.id,
					transcripts: transcripts.id,
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		t.discord.userSends(ticket, member, "hello");
		const copy = await t.discord.waitForBotMessage(transcripts, {
			after: start,
		});
		expect(t.discord.redact(copy.body.content)).toBe(
			"A ticket with no owner: [<@<user:member>>]: hello",
		);
	});

	it("KNOWN BUG: closing a ticket whose topic has no mark changes a + or ~ inside it", async () => {
		const guild = t.discord.createGuild();
		const category = guild.addChannel("TICKETS", { type: 4 });
		const ticket = guild.addChannel("ticket-by-hand", {
			parent_id: category.id,
			topic: "C++ help",
		});
		await t.bot.query(
			"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
			[guild.id, JSON.stringify({ category: category.id })],
		);
		t.discord.deliverGuild(guild);
		const msg = t.discord.userSends(ticket, guild.owner, "done here");
		const start = t.discord.mark();
		t.discord.userReacts(msg, guild.owner, "🗑️");
		const edit = await t.discord.waitForCall(
			(c) =>
				c.route === "PATCH /channels/:channel_id" &&
				c.params.channel_id === ticket.id,
			{ after: start },
		);
		expect(edit.body).toEqual({
			name: "closing-ticket-by-hand",
			topic: "C×+ help",
		});
	});
});
