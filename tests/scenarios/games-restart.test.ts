// Every game is a persistent element (src/bot/features/games): its buttons keep working
// after the bot restarts (a deploy or a crash), from the stored state. (Battleship's old
// setup-only boards, BTTL, are pressed after a restart in games-migration.test.ts.)

import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import { pressComponent } from "../harness/conversation";
import { buttonsOf, idNamed, rowsOf, textOf } from "../harness/layout";
import {
	type FakeMessage,
	type FakeUser,
	shardOf,
	snowflake,
} from "../../sim/fake-discord";

type Button = { custom_id?: string; label?: string; disabled?: boolean };

describe("games after a restart", () => {
	const t = useBot();
	// times move with the clock: shown as <t:…:R>
	beforeEach(() => {
		t.discord.redactTimes = true;
	});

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
		// rock paper scissors is /play's answer
		const rps = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "rock_paper_scissors" },
		]);
		await t.discord.waitForInteractionResponse(rps);
		const rpsMsg = t.discord.replyMessage(rps);
		// a battleship player's own board: a reply only they see
		const bsMark = t.discord.mark();
		t.discord.userSends(s.general, s.alice, "ip!battleship");
		await t.discord.waitForBotMessage(s.general, { after: bsMark });
		const bs = t.discord.botMessagesIn(s.general).at(-1)!;
		await click(bs, s.bob, idNamed(bs, "join"));
		const opened = t.discord.clickButton(bs, s.alice, idNamed(bs, "board"));
		await t.discord.waitForInteractionResponse(opened);
		const bsBoard = t.discord.replyMessage(opened);

		await t.bot.restart();

		const after: Record<string, string> = {};
		for (const [msg, who, name] of posted) {
			const id = idNamed(msg, name);
			const r = await click(msg, who, id);
			const kind = /E\|(\w+)\|/.exec(id)?.[1] ?? "?";
			after[kind] =
				r.type + " " + t.discord.redact(textOf(r.data)).split("\n")[0];
		}
		const b = await click(bsBoard, s.alice, idNamed(bsBoard, "num,x,0"));
		after.BSB =
			b.type + " " + t.discord.redact(textOf(b.data)).split("\n")[0];
		const r = await click(rpsMsg, s.bob, idNamed(rpsMsg, "paper"));
		after.RPS =
			r.type + " " + t.discord.redact(textOf(r.data)).split("\n")[1];
		expect(after).toMatchInlineSnapshot(`
			{
			  "BSB": "7 **Your board**",
			  "BSG": "7 ### Battleship",
			  "C4": "7 ### Connect 4",
			  "CALC": "7 \`\`\`",
			  "CG": "7 ### Circle Game",
			  "CHK": "7 ### Checkers",
			  "GOI": "4 <:error:0> Only <@<user:alice>> can play this game. To start your own, use </play:<id>>.",
			  "ITTT": "7 ### Infinite Tic Tac Toe",
			  "PS2": "7 ### Paper Soccer",
			  "RPS": "7 Player 1: <@<user:alice>> hasn't picked yet.",
			  "TTT": "7 ### Tic Tac Toe",
			  "UTTT": "7 ### Ultimate Tic Tac Toe",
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
		const join = idNamed(msg, "join");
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
		expect(t.discord.redact(textOf(r.data))).toContain(
			"It's <@<user:alice>>'s turn (<:ttt_x:0>).",
		);
		// and its buttons act
		const moved = await click(msg, s.alice, buttonsOf(msg)[0]!.custom_id!);
		expect(moved.type).toBe(7);
		expect(t.discord.redact(textOf(moved.data))).toContain(
			"It's <@<user:bob>>'s turn (<:ttt_o:0>).",
		);
	});
});

describe("games with two bot processes", () => {
	const t = useBot({ shards: 2, botProcesses: 2 });
	// times move with the clock: shown as <t:…:R>
	beforeEach(() => {
		t.discord.redactTimes = true;
	});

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
