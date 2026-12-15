// Discord's length limits against user input: text that ends up in a message, a button
// label or an autocomplete choice can be longer than Discord takes. The fake refuses what
// Discord refuses (400, code 50035 "Invalid Form Body"), so these show what the user gets.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { rowsOf, textOf } from "../harness/layout";
import type { FakeChannel, FakeUser } from "../harness/fake-discord";

const POST_MSG = "POST /channels/:channel_id/messages";
const CALLBACK = "POST /interactions/:interaction_id/:token/callback";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("Discord's limits on what users type", () => {
	const t = useBot();

	/** A guild; `settings` are columns of its row, stored before it's delivered. */
	async function setup(settings: { [column: string]: string } = {}) {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const cols = Object.entries({ prefix: "ip!", ...settings });
		if (Object.keys(settings).length)
			await t.bot.query(
				`insert into guilds (id, ${cols.map(([k]) => k).join(", ")}) values (?, ${cols.map(() => "?").join(", ")})`,
				[guild.id, ...cols.map(([, v]) => v)],
			);
		t.discord.deliverGuild(guild);
		return { guild, general, owner: guild.owner };
	}

	/** The messages the bot tried to post after `cmd`: status, and what Discord got. */
	async function run(channel: FakeChannel, user: FakeUser, cmd: string) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		await t.discord.waitForCall((c) => c.route === POST_MSG, {
			after: start,
		});
		await sleep(300);
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === POST_MSG && c.params.channel_id === channel.id,
			)
			.map((c) => ({
				status: c.status,
				content: t.discord.redact(String(c.body.content ?? "")),
			}));
	}

	it("a custom command whose text is one line close to 2000 characters", async () => {
		const text = "x".repeat(1990);
		// a saved reply, as /command stores it
		const s = await setup({
			custom_commands: JSON.stringify({
				long: { type: "command", text },
			}),
		});
		const sent = await run(s.general, s.owner, "ip!long");
		// `<@user>, ` makes the line longer than 2000 characters: it is cut into two messages
		expect(sent.map((m) => m.status)).toEqual([200, 200]);
		expect(sent.map((m) => m.content).join("")).toBe(
			"<@<user:owner>>, " + text,
		);
	});

	it("a typed duration longer than an autocomplete choice may be", async () => {
		const s = await setup();
		const start = t.discord.mark();
		t.discord.autocomplete(s.general, s.owner, "remindme", [
			{
				type: 3,
				name: "when",
				value: "1h " + "2".repeat(120),
				focused: true,
			},
			{ type: 3, name: "message", value: "hi" },
		]);
		await t.discord.waitForCall((c) => c.route === CALLBACK, {
			after: start,
		});
		const [call] = t.discord.callsSince(start, (c) => c.route === CALLBACK);
		// the choices that echo what was typed are longer than Discord takes: left out
		expect(call!.status).toBe(204);
		for (const c of call!.body.data.choices as { value: string }[])
			expect(c.value.length).toBeLessThanOrEqual(100);
	});
});

describe("an answer Discord refuses (Invalid Form Body)", () => {
	const t = useBot();

	type Button = { custom_id?: string; label?: string };
	const buttons = (msg: { components?: any[] }): Button[] =>
		rowsOf(msg).flatMap((r) => r.components);
	const named = (msg: { components?: any[] }, name: string) =>
		buttons(msg).find((b) => b.custom_id?.endsWith("|" + name))!.custom_id!;

	/** A tic tac toe game alice started; bob is yet to join. */
	async function game() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.makeUser("alice");
		const bob = t.discord.makeUser("bob");
		guild.addMember(alice);
		guild.addMember(bob);
		t.discord.deliverGuild(guild);
		const mark = t.discord.mark();
		t.discord.userSends(general, alice, "ip!tictactoe");
		await t.discord.waitForBotMessage(general, { after: mark });
		const msg = t.discord.botMessagesIn(general).at(-1)!;
		return { general, alice, bob, msg };
	}

	it("a refused update isn't sent again: the press answers with an error, the next one redraws", async () => {
		const s = await game();
		t.discord.refuseRoutes.set(CALLBACK, 1);
		const start = t.discord.mark();
		const ix = t.discord.clickButton(s.msg, s.bob, named(s.msg, "join"));
		const r = await t.discord.waitForInteractionResponse(ix);
		const calls = t.discord.callsSince(start, (c) => c.route === CALLBACK);
		// the update once (refused), then the error answer to the same interaction
		expect(calls.map((c) => [c.status, c.body.type])).toEqual([
			[400, 7],
			[204, 4],
		]);
		expect(r.type).toBe(4);
		expect(r.data.content).toContain("Something went wrong on my side");
		// the join was stored before the answer: the message still shows the old render, so
		// the next press redraws the game as stored (E1), and its buttons act
		const redraw = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(s.msg, s.bob, named(s.msg, "join")),
		);
		expect(redraw.type).toBe(7);
		expect(t.discord.redact(textOf(redraw.data))).toBe(
			"It's your turn <@<user:alice>>, You are X",
		);
		const moved = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(
				s.msg,
				s.alice,
				buttons(s.msg)[0]!.custom_id!,
			),
		);
		expect(moved.type).toBe(7);
		expect(t.discord.redact(textOf(moved.data))).toBe(
			"It's your turn <@<user:bob>>, You are O",
		);
	});
});
