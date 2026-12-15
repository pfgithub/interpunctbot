// Discord's length limits against user input: text that ends up in a message, a button
// label or an autocomplete choice can be longer than Discord takes. The fake refuses what
// Discord refuses (400, code 50035 "Invalid Form Body"), so these show what the user gets.

import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import { postsAnswering } from "../harness/conversation";
import { ROUTES } from "../harness/route-names";
import { buttonsOf, idNamed, textOf } from "../harness/layout";
import type { FakeChannel, FakeUser } from "../harness/fake-discord";

const CALLBACK = ROUTES.callback;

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
		return (await postsAnswering(t.discord, channel, user, cmd)).map(
			(c) => ({
				status: c.status,
				content: t.discord.redact(String(c.body.content ?? "")),
			}),
		);
	}

	it("a custom command whose text is one line close to 2000 characters", async () => {
		const text = "x".repeat(1990);
		// a saved reply, as /command stores it
		const s = await setup({
			custom_commands: JSON.stringify({
				long: { type: "reply", text },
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

	/** A tic tac toe game alice started; bob is yet to join. */
	async function game() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.createUser("alice");
		const bob = t.discord.createUser("bob");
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
		t.bot.allowErrorLogs();
		const s = await game();
		t.discord.refuseRoutes.set(CALLBACK, 1);
		const start = t.discord.mark();
		const ix = t.discord.clickButton(s.msg, s.bob, idNamed(s.msg, "join"));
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
			t.discord.clickButton(s.msg, s.bob, idNamed(s.msg, "join")),
		);
		expect(redraw.type).toBe(7);
		expect(t.discord.redact(textOf(redraw.data))).toBe(
			"It's your turn <@<user:alice>>, You are X",
		);
		const moved = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(
				s.msg,
				s.alice,
				buttonsOf(s.msg)[0].custom_id,
			),
		);
		expect(moved.type).toBe(7);
		expect(t.discord.redact(textOf(moved.data))).toBe(
			"It's your turn <@<user:bob>>, You are O",
		);
	});

	it("KNOWN BUG: a refused answer is reported twice: as a background failure and by the handler's error path", async () => {
		t.bot.allowErrorLogs();
		const s = await game();
		/** every report's source, guild and count, as one line each */
		const reports = async () =>
			(
				await t.bot.query<{
					source: string;
					guild_id: string;
					count: number | string;
				}>("select source, guild_id, count from error_reports")
			)
				.map((r) => `${r.source} ${r.guild_id} ${Number(r.count)}`)
				.sort();
		const before = await reports();
		const added = async () =>
			(await reports())
				.filter((r) => !before.includes(r))
				.map((r) => r.split(" ")[0]);
		t.discord.refuseRoutes.set(CALLBACK, 1);
		const ix = t.discord.clickButton(s.msg, s.bob, idNamed(s.msg, "join"));
		await t.discord.waitForInteractionResponse(ix);
		await vi.waitFor(async () =>
			expect(await added()).toEqual(["background", "el:TTT"]),
		);
	});
});
