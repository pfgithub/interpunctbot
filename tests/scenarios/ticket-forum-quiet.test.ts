// Tickets: transcripts in a forum (a post per ticket, beside the transcripts channel or
// instead of it), and the autoclose for quiet tickets (any ticket nobody wrote in for the
// time, with Keep open on its warning).

import { describe, expect, it } from "vitest";
import { ChannelType } from "discord-api-types/v10";
import { dbJson, useBot } from "../harness/bot";
import { textOf } from "../harness/layout";
import { Panel, untimed } from "../harness/features/panels";
import {
	addTicketCategory,
	panelReplies,
	postTicketButton,
	pressTicketButton,
	setUpTickets,
	storedTicketSettings,
} from "../harness/features/tickets";
import type { FakeChannel } from "../../sim/fake-discord";

describe("tickets: forum transcripts and quiet tickets", () => {
	const t = useBot();

	/** A server; `ticket`: its ticket settings, stored before the bot sees it. */
	async function server(ticket?: (category: string) => object) {
		const guild = t.discord.createGuild();
		const config = guild.addChannel("config");
		const category = addTicketCategory(guild);
		const transcripts = guild.addChannel("transcripts");
		const forum = guild.addChannel("ticket-posts", {
			type: ChannelType.GuildForum,
		});
		const member = guild.addUser("member");
		if (ticket)
			await t.bot.query(
				"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
				[guild.id, "ip!", JSON.stringify(ticket(category.id))],
			);
		t.discord.deliverGuild(guild);
		return { guild, config, category, transcripts, forum, member };
	}

	/** The posts (threads) made in `forum`. */
	const postsIn = (
		s: Awaited<ReturnType<typeof server>>,
		forum: FakeChannel,
	) => s.guild.channels.filter((c) => c.parent_id === forum.id);

	it("the transcripts menu takes a channel and a forum; each ticket gets a post, and messages are copied to both", async () => {
		const s = await server();
		const posted = await setUpTickets(
			t.discord,
			s.config,
			s.guild.owner,
			s.category,
		);
		await posted.panel.choose("No transcripts", [
			s.transcripts.id,
			s.forum.id,
		]);
		const stored = await storedTicketSettings(t.bot, s.guild.id);
		expect(stored?.transcripts).toBe(s.transcripts.id);
		expect(stored?.transcriptsForum).toBe(s.forum.id);

		const { channel } = await pressTicketButton(
			t.discord,
			posted,
			s.member,
		);
		const [post] = postsIn(s, s.forum);
		expect(post?.name).toBe("member");
		expect(post?.type).toBe(ChannelType.PublicThread);
		// the topic links to the post
		expect(t.discord.redact(channel.topic)).toBe(
			"~ <@<user:member>>'s ticket · transcript: <#<channel:member>>",
		);
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "hello there");
		const inPost = await t.discord.waitForBotMessage(post!, {
			after: start,
			matchText: /hello there/,
		});
		const inChannel = await t.discord.waitForBotMessage(s.transcripts, {
			after: start,
			matchText: /hello there/,
		});
		expect(t.discord.redact(inPost.body.content)).toBe(
			t.discord.redact(inChannel.body.content),
		);
		expect(
			t.discord.redact(textOf(t.discord.botMessagesIn(post!)[0])),
		).toBe(
			"🎫 <@<user:member>>'s ticket. Every message sent in it is copied here.",
		);
	});

	it("a forum alone: the ticket's messages go to its post only", async () => {
		const s = await server();
		const posted = await setUpTickets(
			t.discord,
			s.config,
			s.guild.owner,
			s.category,
		);
		await posted.panel.choose("No transcripts", [s.forum.id]);
		const { channel } = await pressTicketButton(
			t.discord,
			posted,
			s.member,
		);
		const [post] = postsIn(s, s.forum);
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "only in the post");
		await t.discord.waitForBotMessage(post!, {
			after: start,
			matchText: /only in the post/,
		});
		expect(t.discord.botMessagesIn(s.transcripts)).toEqual([]);
	});

	it("two text channels for the transcripts: one of each, and nothing is saved", async () => {
		const s = await server();
		const other = s.guild.addChannel("other");
		const posted = await setUpTickets(
			t.discord,
			s.config,
			s.guild.owner,
			s.category,
		);
		const replies = await posted.panel.choose("No transcripts", [
			s.transcripts.id,
			other.id,
		]);
		expect(panelReplies(t.discord, replies)).toEqual([
			"<:warning:0> Choose one channel for the transcripts, one forum, or one of each.",
		]);
		const stored = await storedTicketSettings(t.bot, s.guild.id);
		expect(stored?.transcripts).toBeUndefined();
	});

	it("the autoclose menu has each time for quiet tickets too", async () => {
		const s = await server();
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.guild.owner,
			"ip!ticket",
		);
		await panel.choose("Choose a category", [s.category.id]);
		await panel.choose("Never", ["q3600000"]);
		const stored = await storedTicketSettings(t.bot, s.guild.id);
		expect(stored?.autoclose).toBe(60 * 60_000);
		expect(stored?.autocloseInactive).toBe(true);
		await panel.choose("Never", ["3600000"]);
		const after = await storedTicketSettings(t.bot, s.guild.id);
		expect(after?.autoclose).toBe(60 * 60_000);
		expect(after?.autocloseInactive).toBeUndefined();
	});

	/** A server whose tickets close after `autoclose` ms without a message. */
	async function quietServer(autoclose: number) {
		const s = await server((category) => ({
			category,
			welcome: "Hi.",
			autoclose,
			autocloseInactive: true,
			deleteAfter: 60_000,
		}));
		const posted = await postTicketButton(
			t.discord,
			s.config,
			s.guild.owner,
		);
		return { ...s, posted };
	}

	it("a quiet ticket closes the time after its latest message", async () => {
		const s = await quietServer(1500);
		const { channel } = await pressTicketButton(
			t.discord,
			s.posted,
			s.member,
		);
		await new Promise((done) => setTimeout(done, 700));
		const wrote = Date.now();
		t.discord.userSends(channel, s.member, "still here");
		const closed = await t.discord.waitForBotMessage(channel, {
			after: t.discord.mark(),
			matchText: /^🔒 Closed/,
		});
		// not at the first due time: 1.5 seconds after the message
		expect(Date.now() - wrote).toBeGreaterThanOrEqual(1400);
		expect(untimed(textOf(closed.body))).toBe(
			"🔒 Closed because nothing was written in it for 1 second, 500ms. This channel is deleted <t:…:R>.",
		);
	});

	it("the warning says how long it was quiet, and Keep open starts the time again", async () => {
		const s = await quietServer(10 * 60_000);
		const { channel } = await pressTicketButton(
			t.discord,
			s.posted,
			s.member,
		);
		const key = "TICKET_AUTOCLOSE:" + channel.id;
		const rows = await t.bot.query<{
			id: number;
			due_at: string;
			event: unknown;
		}>(
			"select id, due_at, event from timed_events where key = ? and completed = ? order by due_at",
			[key, false],
		);
		expect(rows).toHaveLength(2);
		// the warning's time has come while the bot was down: the ticket opened 8 minutes ago
		const warn = dbJson<{ data: { from: number } }>(rows[0]!.event);
		warn.data.from = Date.now() - 8 * 60_000;
		const start = t.discord.mark();
		await t.bot.restart(async () => {
			await t.bot.query(
				"update timed_events set due_at = ?, event = ? where id = ?",
				[Date.now() - 1000, JSON.stringify(warn), rows[0]!.id],
			);
		});
		await t.discord.waitForBotMessage(channel, { after: start });
		const warning = t.discord.botMessagesIn(channel).at(-1)!;
		expect(t.discord.redact(untimed(textOf(warning)))).toBe(
			"<@<user:member>>, this ticket closes <t:…:R> because nothing has been written in it for 10 minutes. Write a message or press **Keep open** to keep it open.",
		);
		const before = Date.now();
		await new Panel(t.discord, warning, s.member).press("Keep open");
		expect(t.discord.redact(textOf(warning))).toBe(
			"🔓 <@<user:member>> kept this ticket open.",
		);
		const after = await t.bot.query<{ due_at: string }>(
			"select due_at from timed_events where key = ? and completed = ? and status = ? order by due_at",
			[key, false, "NEW"],
		);
		// the warning and the close again, counted from the press
		expect(after).toHaveLength(2);
		const closeAt = Number(after[1]!.due_at);
		expect(closeAt - before).toBeGreaterThanOrEqual(10 * 60_000 - 100);
	});
});
