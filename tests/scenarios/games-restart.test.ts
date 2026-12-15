// Every game is a persistent element (src/bot/features/games): its buttons keep working
// after the bot restarts (a deploy or a crash), from the stored state. (Battleship's old
// setup-only boards, BTTL, are pressed after a restart in games-migration.test.ts.)

import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import { pressComponent } from "../harness/conversation";
import { rowsOf, textOf } from "../harness/layout";
import {
	type FakeMessage,
	type FakeUser,
	shardOf,
	snowflake,
} from "../harness/fake-discord";

type Button = { custom_id?: string; label?: string; disabled?: boolean };

describe("games after a restart", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.createUser("alice");
		const bob = t.discord.createUser("bob");
		guild.addMember(alice);
		guild.addMember(bob);
		t.discord.deliverGuild(guild);
		return { guild, general, alice, bob };
	}

	const buttons = (msg: FakeMessage): Button[] =>
		rowsOf(msg).flatMap((r) => r.components);
	function named(msg: FakeMessage, name: string): string {
		const b = buttons(msg).find((x) => x.custom_id?.endsWith("|" + name));
		if (!b)
			throw new Error(
				`no ${name} in ${buttons(msg)
					.map((x) => x.custom_id)
					.join(" ")}`,
			);
		return b.custom_id!;
	}
	const click = (msg: FakeMessage, user: FakeUser, customId: string) =>
		pressComponent(t.discord, msg, user, customId);

	it("every kind of game is pressed from its stored state", async () => {
		const s = setup();
		// [command, who presses after the restart, the button's name]
		const games: [string, FakeUser, string][] = [
			["ip!tictactoe", s.bob, "join"],
			["ip!circlegame", s.bob, "join"],
			["ip!papersoccer", s.bob, "join"],
			["ip!calculator", s.alice, "I,4"],
			["ip!ultimatetictactoe", s.bob, "join"],
			["ip!connect4", s.bob, "join"],
			["ip!checkers", s.bob, "join"],
			["ip!infinitetictactoe", s.bob, "join"],
			["ip!battleship", s.bob, "join"],
			["ip!goi", s.bob, "GO_up"],
		];
		const posted: [FakeMessage, FakeUser, string][] = [];
		for (const [cmd, who, name] of games) {
			const mark = t.discord.mark();
			t.discord.userSends(s.general, s.alice, cmd);
			await t.discord.waitForBotMessage(s.general, { after: mark });
			posted.push([
				t.discord.botMessagesIn(s.general).at(-1)!,
				who,
				name,
			]);
		}
		// rock paper scissors is posted in the channel by /play
		const rpsMark = t.discord.mark();
		const rps = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "rock_paper_scissors" },
		]);
		await t.discord.waitForInteractionResponse(rps);
		await t.discord.waitForBotMessage(s.general, { after: rpsMark });
		const rpsMsg = t.discord.botMessagesIn(s.general).at(-1)!;
		// a battleship player's own board: a reply only they see
		const bsMark = t.discord.mark();
		t.discord.userSends(s.general, s.alice, "ip!battleship");
		await t.discord.waitForBotMessage(s.general, { after: bsMark });
		const bs = t.discord.botMessagesIn(s.general).at(-1)!;
		await click(bs, s.bob, named(bs, "join"));
		const opened = await click(bs, s.alice, named(bs, "board"));
		const bsBoard = t.discord.existingMessage(
			s.general,
			t.discord.botUser,
			"",
		);
		bsBoard.components = opened.data.components;
		bsBoard.flags = opened.data.flags;

		await t.bot.restart();

		const after: Record<string, string> = {};
		for (const [msg, who, name] of posted) {
			const id = named(msg, name);
			const r = await click(msg, who, id);
			const kind = /E\|(\w+)\|/.exec(id)?.[1] ?? "?";
			after[kind] =
				r.type + " " + t.discord.redact(textOf(r.data)).split("\n")[0];
		}
		const b = await click(bsBoard, s.alice, named(bsBoard, "num,x,0"));
		after.BSB =
			b.type + " " + t.discord.redact(textOf(b.data)).split("\n")[0];
		const r = await click(rpsMsg, s.bob, named(rpsMsg, "paper"));
		after.RPS =
			r.type + " " + t.discord.redact(textOf(r.data)).split("\n")[1];
		expect(after).toMatchInlineSnapshot(`
			{
			  "BSB": "7 **Your board**",
			  "BSG": "7 **Battleship**",
			  "C4": "7 ",
			  "CALC": "7 \`\`\`",
			  "CG": "7 It's your turn <@<user:alice>>",
			  "CHK": "7 **Checkers**",
			  "GOI": "4 <:error:0> Only the player who started this game can press its buttons.",
			  "ITTT": "7 <@<user:alice>>'s turn (X)",
			  "PS2": "7 -",
			  "RPS": "7 Player 1: <@<user:alice>>, has not picked yet",
			  "TTT": "7 It's your turn <@<user:alice>>, You are X",
			  "UTTT": "7 ",
			}
		`);
	});

	it("an answer Discord refused still moved the game on: the next press redraws it, and the one after acts", async () => {
		t.bot.allowErrorLogs();
		const s = setup();
		const mark = t.discord.mark();
		t.discord.userSends(s.general, s.alice, "ip!tictactoe");
		await t.discord.waitForBotMessage(s.general, { after: mark });
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		const join = named(msg, "join");
		// Discord takes no answer: the interaction is "unknown" by the time it arrives
		t.discord.interactionDeadlineMs = -1;
		try {
			t.bot.allowEdgeRefusals();
			t.discord.clickButton(msg, s.bob, join);
			await vi.waitFor(
				() =>
					expect(t.discord.interactionErrors.length).toBeGreaterThan(
						0,
					),
				{ timeout: 5000 },
			);
		} finally {
			t.discord.interactionDeadlineMs = 3000;
			// the refusal this test is about
			t.discord.interactionErrors.splice(0);
		}
		// the state was stored before the answer: the message still shows stage 0, so the
		// press redraws the game as stored
		const r = await click(msg, s.bob, join);
		expect(r.type).toBe(7);
		expect(t.discord.redact(textOf(r.data))).toBe(
			"It's your turn <@<user:alice>>, You are X",
		);
		// and its buttons act
		const moved = await click(msg, s.alice, buttons(msg)[0]!.custom_id!);
		expect(moved.type).toBe(7);
		expect(t.discord.redact(textOf(moved.data))).toBe(
			"It's your turn <@<user:bob>>, You are O",
		);
	});
});

describe("games with two bot processes", () => {
	const t = useBot({ shards: 2, botProcesses: 2 });

	it("a game is played in the process that has its guild, either one", async () => {
		for (const shard of [0, 1]) {
			let id: string;
			do id = snowflake();
			while (shardOf(id, 2) !== shard);
			const guild = t.discord.createGuild({ id });
			const general = guild.addChannel("general");
			const alice = t.discord.createUser("alice");
			const bob = t.discord.createUser("bob");
			guild.addMember(alice);
			guild.addMember(bob);
			t.discord.deliverGuild(guild);

			const mark = t.discord.mark();
			t.discord.userSends(general, alice, "ip!connect4");
			await t.discord.waitForBotMessage(general, { after: mark });
			const msg = t.discord.botMessagesIn(general).at(-1)!;
			const ids = rowsOf(msg).flatMap((r) =>
				r.components.map((c) => (c.custom_id as string) ?? ""),
			);
			const joined = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					msg,
					bob,
					ids.find((c) => c.endsWith("|join"))!,
				),
			);
			expect(joined.type).toBe(7);
			const move = rowsOf(joined.data)
				.flatMap((r) => r.components as Button[])
				.find((b) => b.label === "1")!.custom_id!;
			const moved = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, alice, move),
			);
			expect(moved.type).toBe(7);
		}
	});
});
