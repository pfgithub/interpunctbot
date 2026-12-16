// Button games other than battleship (games-battleship.test.ts): tic tac toe, connect4, checkers,
// ultimate / infinite tic tac toe, paper soccer, circle game, calculator, and battleship's
// old setup-only boards. All of them store their state in the `elements` table and redraw
// the message with an UPDATE_MESSAGE (type 7) response.

import { describe, expect, it, vi } from "vitest";
import { parseCustomId } from "../../src/bot/framework/elements/custom-id";
import { stripPosition } from "../../src/bot/framework/message";
import { useBot, dbJson, type BotProcess } from "../harness/bot";
import { pressComponent } from "../harness/conversation";
import {
	buttonsOf,
	idNamed,
	idOf,
	labelRows,
	rowsOf,
	textOf,
} from "../harness/layout";
import {
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../../sim/fake-discord";

// The stored button games: rows of the framework's `elements` table (kind, stage, state).
type Rows = { components: { custom_id?: string }[] }[];

/**
 * The stored game the buttons of a bot response belong to, once the bot has saved the state
 * they show (`{ kind, stage, state }`). The response alone doesn't mean the row is written;
 * the buttons' custom ids (`#n#E|<kind>|<id>|<stage>|<name>`) carry the stage the row has.
 */
async function savedGame(bot: BotProcess, rows: Rows): Promise<any> {
	const key = rows
		.flatMap((r) => r.components)
		.map((c) => c.custom_id && parseCustomId(stripPosition(c.custom_id)))
		.find((k) => k);
	if (!key) throw new Error("no game buttons in the response");
	const { id, stage } = key;
	return await vi.waitFor(
		async () => {
			const [row] = await bot.query<{
				kind: string;
				stage: number | string;
				state: string;
			}>("select kind, stage, state from elements where id = ?", [id]);
			if (!row) throw new Error(`no elements row for game ${id}`);
			expect(Number(row.stage)).toBe(stage);
			return {
				kind: row.kind,
				stage: Number(row.stage),
				state: dbJson(row.state),
			};
		},
		{ timeout: 5000 },
	);
}

const EPHEMERAL = 1 << 6;

describe("button games", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.createUser("alice");
		const bob = t.discord.createUser("bob");
		const carol = t.discord.createUser("carol");
		guild.addMember(alice);
		guild.addMember(bob);
		guild.addMember(carol);
		t.discord.deliverGuild(guild);
		return { guild, general, alice, bob, carol };
	}

	/** Send a text command and return the bot's posted message. */
	async function command(channel: FakeChannel, user: FakeUser, text: string) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		const call = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		const msg = t.discord.botMessagesIn(channel).at(-1)!;
		return {
			content: textOf(call.body),
			msg,
			rows: rowsOf(call.body),
		};
	}

	/** Click a button and wait for the bot's response. */
	const click = (msg: FakeMessage, user: FakeUser, customId: string) =>
		pressComponent(t.discord, msg, user, customId);

	/** Start a game with `alice` and have `bob` join. Returns the playing message. */
	async function startAndJoin(s: ReturnType<typeof setup>, cmd: string) {
		const g = await command(s.general, s.alice, cmd);
		const r = await click(g.msg, s.bob, idNamed(g.rows, "join"));
		expect(r.type).toBe(7);
		return { msg: g.msg, joining: g, r, rows: rowsOf(r.data) };
	}

	async function lastGame(kind: string) {
		const row = (
			await t.bot.query<{
				stage: number | string;
				state: string;
			}>(
				"select stage, state from elements where kind = ? order by id desc limit 1",
				[kind],
			)
		)[0]!;
		return { stage: Number(row.stage), state: dbJson(row.state) };
	}

	// ---------------------------------------------------------------- giving up

	describe("giving up", () => {
		it.each([
			"ip!tictactoe",
			"ip!connect4",
			"ip!checkers",
			"ip!ultimatetictactoe",
			"ip!papersoccer",
			"ip!circlegame",
		])(
			"%s: the player not to move can give up, and the other player wins",
			async (cmd) => {
				const s = setup();
				const g = await startAndJoin(s, cmd);
				// alice, who started the game, moves first
				const r = await click(g.msg, s.bob, idNamed(g.rows, "give_up"));
				expect(r.type).toBe(7);
				expect(t.discord.redact(textOf(r.data))).toMatch(
					/<@<user:alice>> won/,
				);
			},
		);
	});

	// ---------------------------------------------------------------- shared joining flow

	describe("joining (the lobby every two-player game shares)", () => {
		it("the starting message", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!connect4");
			expect(t.discord.redact(g.content)).toMatchInlineSnapshot(
				`
				"### Connect 4
				<@<user:alice>> wants to play. Anyone can join.
				-# Get four in a row, in any direction."
			`,
			);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "Join | Cancel | Rules",
				]
			`);
		});

		it("rules are an ephemeral reply and don't advance the game", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!connect4");
			const r = await click(g.msg, s.carol, idNamed(g.rows, "rules"));
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(textOf(r.data)).toMatchInlineSnapshot(
				`"Try to get 4 in a row in any direction, including diagonal."`,
			);
			// the join button still works
			const joined = await click(g.msg, s.bob, idNamed(g.rows, "join"));
			expect(joined.type).toBe(7);
		});

		it("only the starter can cancel", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!checkers");
			const denied = await click(g.msg, s.bob, idNamed(g.rows, "end"));
			expect(t.discord.redact(textOf(denied.data))).toMatchInlineSnapshot(
				`"<:error:0> Only <@<user:alice>> can cancel."`,
			);
			expect(denied.data.flags).toBe(EPHEMERAL);
			const r = await click(g.msg, s.alice, idNamed(g.rows, "end"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Checkers
				Canceled by <@<user:alice>>."
			`);
			expect(rowsOf(r.data)).toEqual([]);
			// the stored message is updated in place
			expect(textOf(g.msg)).toBe(textOf(r.data));
		});

		it("joining your own game offers 'play against yourself' (a copy of the game)", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!uttt");
			const join = t.discord.clickButton(
				g.msg,
				s.alice,
				idNamed(g.rows, "join"),
			);
			const r = await t.discord.waitForInteractionResponse(join);
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(textOf(r.data)).toBe("You are already in the game.");
			expect(labelRows(rowsOf(r.data))).toEqual([
				"Play against yourself",
			]);
			// the copy is in the message only alice sees, and its button is there
			const anyway = await click(
				t.discord.replyMessage(join),
				s.alice,
				rowsOf(r.data)[0]!.components[0]!.custom_id!,
			);
			expect(anyway.type).toBe(7);
			expect(t.discord.redact(textOf(anyway.data))).toContain(
				"<@<user:alice>>",
			);
		});
	});

	// ---------------------------------------------------------------- tic tac toe

	describe("tic tac toe", () => {
		const start = (s: ReturnType<typeof setup>) =>
			command(s.general, s.alice, "ip!tictactoe");

		it("start → join → play to a win", async () => {
			const s = setup();
			const g = await start(s);
			expect(t.discord.redact(g.content)).toMatchInlineSnapshot(
				`
				"### Tic Tac Toe
				<@<user:alice>> wants to play. Anyone can join.
				-# Get three in a row."
			`,
			);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "Join | Cancel",
				]
			`);

			let r = await click(g.msg, s.bob, idNamed(g.rows, "join"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`
				"### Tic Tac Toe
				It's <@<user:alice>>'s turn (X).
				-# X <@<user:alice>> vs O <@<user:bob>>
				-# Press an empty square to put your mark there."
			`,
			);
			let rows = rowsOf(r.data);
			expect(labelRows(rows)).toMatchInlineSnapshot(`
				[
				  "· | · | ·",
				  "· | · | ·",
				  "· | · | ·",
				  "Give Up",
				]
			`);

			// X = alice, O = bob. alice takes the top row.
			const moves: [FakeUser, string][] = [
				[s.alice, "T,0,0"],
				[s.bob, "T,0,1"],
				[s.alice, "T,1,0"],
				[s.bob, "T,1,1"],
				[s.alice, "T,2,0"],
			];
			for (const [who, tile] of moves) {
				r = await click(g.msg, who, idNamed(rows, tile));
				expect(r.type).toBe(7);
				rows = rowsOf(r.data);
			}
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`
				"### Tic Tac Toe
				🏆 <@<user:alice>> won: three in a row.
				-# X <@<user:alice>> vs O <@<user:bob>>"
			`,
			);
			expect(labelRows(rows)).toMatchInlineSnapshot(`
				[
				  "X(off) | X(off) | X(off)",
				  "O(off) | O(off) | ·(off)",
				  "·(off) | ·(off) | ·(off) | Rematch",
				]
			`);

			// the game is stored in the elements table
			const game = await savedGame(t.bot, rows);
			expect(game.kind).toBe("TTT");
			expect(game.state.mode).toBe("won");
		});

		it("clicking an old (stale) button", async () => {
			const s = setup();
			const g = await start(s);
			// carol's client still shows the lobby
			const lobby = t.discord.olderRender(g.msg);
			await click(g.msg, s.bob, idNamed(g.rows, "join"));
			// g.rows are stage-0 buttons; the game is at stage 1 now: the press only
			// redraws the game as it is
			const r = await click(lobby, s.carol, idNamed(g.rows, "join"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toContain(
				"It's <@<user:alice>>'s turn (X).",
			);
			expect(rowsOf(r.data)[0]!.components[0]!.custom_id).toMatch(
				/^#0#E\|TTT\|[0-9a-z]+\|1\|/,
			);
		});

		it("the other player clicking out of turn is told it's not their turn", async () => {
			const s = setup();
			const g = await start(s);
			const joined = await click(g.msg, s.bob, idNamed(g.rows, "join"));
			const r = await click(
				g.msg,
				s.bob,
				idNamed(rowsOf(joined.data), "T,1,1"),
			);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> It's <@<user:alice>>'s turn. Wait for them to move."`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
		});

		it("someone outside the game clicking a tile", async () => {
			const s = setup();
			const g = await start(s);
			const joined = await click(g.msg, s.bob, idNamed(g.rows, "join"));
			const r = await click(
				g.msg,
				s.carol,
				idNamed(rowsOf(joined.data), "T,1,1"),
			);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> Only <@<user:alice>> and <@<user:bob>> can play this game. To start a game of your own, use </play:<id>>."`,
			);
		});

		it("give up", async () => {
			const s = setup();
			const g = await start(s);
			const joined = await click(g.msg, s.bob, idNamed(g.rows, "join"));
			const r = await click(
				g.msg,
				s.alice,
				idNamed(rowsOf(joined.data), "give_up"),
			);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`
				"### Tic Tac Toe
				🏆 <@<user:bob>> won: <@<user:alice>> gave up.
				-# X <@<user:alice>> vs O <@<user:bob>>"
			`,
			);
		});
	});

	// ---------------------------------------------------------------- connect 4

	describe("connect4", () => {
		it("join → four in a column wins", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			expect(t.discord.redact(textOf(g.r.data))).toMatchInlineSnapshot(`
				"### Connect 4
				It's <@<user:alice>>'s turn (<:e_r:0>).
				<:number1:0><:number2:0><:number3:0><:number4:0><:number5:0><:number6:0><:number7:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				-# <:e_r:0> <@<user:alice>> vs <:e_y:0> <@<user:bob>>
				-# Press a column's number to drop your piece into it."
			`);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "1 | 2 | 3 | 4",
				  "5 | 6 | 7",
				  "Rules | Give Up",
				]
			`);

			let rows = g.rows;
			let r: any;
			// red = alice (column 1), yellow = bob (column 2)
			for (let i = 0; i < 3; i++) {
				r = await click(g.msg, s.alice, idOf(rows, "1"));
				rows = rowsOf(r.data);
				r = await click(g.msg, s.bob, idOf(rows, "2"));
				rows = rowsOf(r.data);
			}
			r = await click(g.msg, s.alice, idOf(rows, "1"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Connect 4
				🏆 <@<user:alice>> won: four in a row.
				<:number1:0><:number2:0><:number3:0><:number4:0><:number5:0><:number6:0><:number7:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_r:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_r:0><:e_y:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_r:0><:e_y:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_r:0><:e_y:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				-# <:e_r:0> <@<user:alice>> vs <:e_y:0> <@<user:bob>>"
			`);
			expect(labelRows(rowsOf(r.data))).toEqual(["Rules | Rematch"]);
			expect(
				(await savedGame(t.bot, rowsOf(r.data))).state.state.status.s,
			).toBe("winner");
		});

		it("moving out of turn", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			const r = await click(g.msg, s.bob, idOf(g.rows, "4"));
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> It's <@<user:alice>>'s turn. Wait for them to move."`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
		});

		it("giving up: a player, on their turn or not; not someone outside the game", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			const outside = await click(
				g.msg,
				s.carol,
				idNamed(g.rows, "give_up"),
			);
			expect(
				t.discord.redact(textOf(outside.data)),
			).toMatchInlineSnapshot(
				`"<:error:0> Only <@<user:alice>> and <@<user:bob>> can play this game. To start a game of your own, use </play:<id>>."`,
			);
			const r = await click(g.msg, s.alice, idNamed(g.rows, "give_up"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Connect 4
				🏆 <@<user:bob>> won: <@<user:alice>> gave up.
				<:number1:0><:number2:0><:number3:0><:number4:0><:number5:0><:number6:0><:number7:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				<:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0><:e_w:0>
				-# <:e_r:0> <@<user:alice>> vs <:e_y:0> <@<user:bob>>"
			`);
		});

		it("clicking after the game is over", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			// bob's client still shows the board before alice gave up
			const playing = t.discord.olderRender(g.msg);
			const over = await click(
				g.msg,
				s.alice,
				idNamed(g.rows, "give_up"),
			);
			const r = await click(
				g.msg,
				s.bob,
				idNamed(rowsOf(over.data), "rules"),
			);
			// rules still work on a finished game
			expect(r.type).toBe(4);
			// a stale move button redraws the finished game
			const stale = await click(playing, s.bob, idOf(g.rows, "3"));
			expect(stale.type).toBe(7);
			expect(textOf(stale.data)).toBe(textOf(over.data));
		});
	});

	// ---------------------------------------------------------------- checkers

	describe("checkers", () => {
		it("join → first move → give up", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!checkers");
			expect(t.discord.redact(textOf(g.r.data))).toMatchInlineSnapshot(`
				"### Checkers
				It's <@<user:alice>>'s turn (<:rt:0>).
				<:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0><:bt:0>
				<:rt:0><:et:0><:r3:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				<:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0><:bt:0>
				<:rt:0><:et:0><:r6:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				<:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0><:bt:0>
				<:rt:0><:et:0><:r9:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				<:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0><:bt:0>
				<:rt:0><:et:0><:rC:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				-# <:rt:0> <@<user:alice>> vs <:bt:0> <@<user:bob>>
				-# Press a piece's number to pick it, then an arrow to move it."
			`);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "↖(off) | ↗(off) | Rules",
				  "↙(off) | ↘(off) | Give Up",
				  "1(off) | 2(off) | 3 | 4(off)",
				  "5(off) | 6 | 7(off) | 8(off)",
				  "9 | A(off) | B(off) | C",
				]
			`);

			// pick the first movable piece, then the first enabled arrow
			const piece = buttonsOf(g.rows).find(
				(b) => /^[1-9A-C]$/.test(b.label ?? "") && !b.disabled,
			)!;
			let r = await click(g.msg, s.alice, piece.custom_id!);
			expect(r.type).toBe(7);
			const arrow = buttonsOf(rowsOf(r.data)).find(
				(b) => /^[↖↗↙↘]$/.test(b.label ?? "") && !b.disabled,
			)!;
			expect(arrow).toBeDefined();
			r = await click(g.msg, s.alice, arrow.custom_id!);
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Checkers
				It's <@<user:bob>>'s turn (<:bt:0>).
				<:et:0><:rt:0><:et:0><:rt:0><:et:0><:b1:0><:et:0><:bt:0>
				<:rt:0><:et:0><:et_2:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				<:et:0><:rt:0><:et:0><:et_2:0><:et:0><:b4:0><:et:0><:bt:0>
				<:rt:0><:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				<:et:0><:rt:0><:et:0><:et_2:0><:et:0><:b7:0><:et:0><:bt:0>
				<:rt:0><:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				<:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bA:0><:et:0><:bt:0>
				<:rt:0><:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				-# <:rt:0> <@<user:alice>> vs <:bt:0> <@<user:bob>>
				-# Press a piece's number to pick it, then an arrow to move it."
			`);

			// bob, whose turn it is, gives up
			r = await click(g.msg, s.bob, idNamed(rowsOf(r.data), "give_up"));
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Checkers
				🏆 <@<user:alice>> won: <@<user:bob>> gave up.
				<:et:0><:rt:0><:et:0><:rt:0><:et:0><:bt:0><:et:0><:bt:0>
				<:rt:0><:et:0><:et_2:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				<:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0><:bt:0>
				<:rt:0><:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				<:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0><:bt:0>
				<:rt:0><:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				<:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0><:bt:0>
				<:rt:0><:et:0><:rt:0><:et:0><:et_2:0><:et:0><:bt:0><:et:0>
				-# <:rt:0> <@<user:alice>> vs <:bt:0> <@<user:bob>>"
			`);
			expect(labelRows(rowsOf(r.data))).toEqual(["Rules | Rematch"]);
		});
	});

	// ---------------------------------------------------------------- ultimate tic tac toe

	describe("ultimate tic tac toe", () => {
		it("join → pick a board → play → give up", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!ultimatetictactoe");
			expect(t.discord.redact(textOf(g.r.data))).toMatchInlineSnapshot(`
				"### Ultimate Tic Tac Toe
				It's <@<user:alice>>'s turn (❎).
				🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨
				🟨1️⃣1️⃣1️⃣⬛2⃣2⃣2⃣⬛3⃣3⃣3⃣🟨
				🟨1️⃣1️⃣1️⃣⬛2⃣2⃣2⃣⬛3⃣3⃣3⃣🟨
				🟨1️⃣1️⃣1️⃣⬛2⃣2⃣2⃣⬛3⃣3⃣3⃣🟨
				🟨⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛🟨
				🟨4⃣4⃣4⃣⬛5⃣5⃣5⃣⬛6⃣6⃣6⃣🟨
				🟨4⃣4⃣4⃣⬛5⃣5⃣5⃣⬛6⃣6⃣6⃣🟨
				🟨4⃣4⃣4⃣⬛5⃣5⃣5⃣⬛6⃣6⃣6⃣🟨
				🟨⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛🟨
				🟨7⃣7⃣7⃣⬛8⃣8⃣8⃣⬛9⃣9⃣9⃣🟨
				🟨7⃣7⃣7⃣⬛8⃣8⃣8⃣⬛9⃣9⃣9⃣🟨
				🟨7⃣7⃣7⃣⬛8⃣8⃣8⃣⬛9⃣9⃣9⃣🟨
				🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨
				-# ❎ <@<user:alice>> vs 🅾️ <@<user:bob>>
				-# Press a board's number to pick the board to play in."
			`);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "1 | 2 | 3",
				  "4 | 5 | 6",
				  "7 | 8 | 9",
				  "Other board(off) | Rules | Give Up",
				]
			`);

			// pick board 5, then square 1
			let r = await click(g.msg, s.alice, idOf(g.rows, "5"));
			expect(r.type).toBe(7);
			expect(labelRows(rowsOf(r.data))).toMatchInlineSnapshot(`
				[
				  "1 | 2 | 3",
				  "4 | 5 | 6",
				  "7 | 8 | 9",
				  "Other board | Rules | Give Up",
				]
			`);
			r = await click(g.msg, s.alice, idOf(rowsOf(r.data), "1"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Ultimate Tic Tac Toe
				It's <@<user:bob>>'s turn (🅾️).
				🟨🟨🟨🟨🟨⬛⬛⬛⬛⬛⬛⬛⬛
				🟨1️⃣2⃣3⃣🟨⬜⬜⬜⬛⬜⬜⬜⬛
				🟨4⃣5⃣6⃣🟨⬜⬜⬜⬛⬜⬜⬜⬛
				🟨7⃣8⃣9⃣🟨⬜⬜⬜⬛⬜⬜⬜⬛
				🟨🟨🟨🟨🟨⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬜⬜⬜⬛❎⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				-# ❎ <@<user:alice>> vs 🅾️ <@<user:bob>>
				-# Press a square's number to play in the board outlined in yellow."
			`);

			r = await click(g.msg, s.bob, idNamed(rowsOf(r.data), "give_up"));
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Ultimate Tic Tac Toe
				🏆 <@<user:alice>> won: <@<user:bob>> gave up.
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬜⬜⬜⬛❎⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				-# ❎ <@<user:alice>> vs 🅾️ <@<user:bob>>"
			`);
		});

		it("the rules include a link button", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!uttt");
			const r = await click(g.msg, s.bob, idNamed(g.rows, "rules"));
			expect(rowsOf(r.data)[0]!.components[0]).toMatchObject({
				style: 5,
				url: "https://interpunct.info/help/fun/ultimatetictactoe",
			});
		});
	});

	// ---------------------------------------------------------------- infinite tic tac toe

	describe("infinite tic tac toe", () => {
		it("join → play → out of turn / taken tile", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!infinitetictactoe");
			expect(t.discord.redact(g.content)).toMatchInlineSnapshot(
				`
				"### Infinite Tic Tac Toe
				<@<user:alice>> wants to play. Anyone can join.
				-# Get three in a row on a board without edges."
			`,
			);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "Join | Cancel | Rules",
				]
			`);
			let r = await click(g.msg, s.bob, idOf(g.rows, "Join"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Infinite Tic Tac Toe
				It's <@<user:alice>>'s turn (X).
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬜⬜⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬜⬜⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬜⬜⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				-# X <@<user:alice>> vs O <@<user:bob>>
				-# Press an empty square in the middle to put your mark there. Your mark becomes the middle of the next move."
			`);
			expect(labelRows(rowsOf(r.data))).toMatchInlineSnapshot(`
				[
				  "·(off) | ·(off) | ·(off) | ·(off) | ·(off)",
				  "·(off) | · | · | · | ·(off)",
				  "·(off) | · | · | · | ·(off)",
				  "·(off) | · | · | · | ·(off)",
				  "·(off) | ·(off) | ·(off) | ·(off) | ·(off)",
				  "Give Up",
				]
			`);

			// tile ids are relative to the centre, which moves to the last tile played
			r = await click(
				g.msg,
				s.alice,
				idNamed(rowsOf(r.data), "TILE,0,0"),
			);
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Infinite Tic Tac Toe
				It's <@<user:bob>>'s turn (O).
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬜⬜⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬜❎⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬜⬜⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				-# X <@<user:alice>> vs O <@<user:bob>>
				-# Press an empty square in the middle to put your mark there. Your mark becomes the middle of the next move."
			`);
			const rows = rowsOf(r.data);
			const notYourTurn = await click(
				g.msg,
				s.alice,
				idNamed(rows, "TILE,1,1"),
			);
			expect(t.discord.redact(textOf(notYourTurn.data))).toBe(
				"<:error:0> It's <@<user:bob>>'s turn. Wait for them to move.",
			);
			const outside = await click(
				g.msg,
				s.carol,
				idNamed(rows, "TILE,1,1"),
			);
			expect(t.discord.redact(textOf(outside.data))).toBe(
				"<:error:0> Only <@<user:alice>> and <@<user:bob>> can play this game. To start a game of your own, use </play:<id>>.",
			);
			const taken = await click(g.msg, s.bob, idNamed(rows, "TILE,0,0"));
			expect(textOf(taken.data)).toMatch(
				/You can't play on that tile\.$/,
			);
			// either player can give up
			expect(buttonsOf(rows).some((b) => b.label === "Give Up")).toBe(
				true,
			);
		});
	});

	describe("infinite tic tac toe: the end", () => {
		it("the game-over line names the X and O players", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!infinitetictactoe");
			const joined = await click(g.msg, s.bob, idOf(g.rows, "Join"));
			// tile ids are relative to the last tile played: X plays (0,0), (1,0), (2,0)
			let rows = rowsOf(joined.data);
			let content = "";
			for (const [user, tile] of [
				[s.alice, "TILE,0,0"],
				[s.bob, "TILE,0,1"],
				[s.alice, "TILE,1,-1"],
				[s.bob, "TILE,0,1"],
				[s.alice, "TILE,1,-1"],
			] as const) {
				const r = await click(g.msg, user, idNamed(rows, tile));
				expect(r.type).toBe(7);
				rows = rowsOf(r.data);
				content = t.discord.redact(textOf(r.data));
			}
			expect(content.split("\n")[0]).toMatchInlineSnapshot(
				`"### Infinite Tic Tac Toe"`,
			);
		});
	});

	// ---------------------------------------------------------------- races

	describe("clicks that arrive while the previous one is still being handled", () => {
		it("a click on the new buttons, before the bot has saved the move, sees the move", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			// Discord answers the move's update slowly: the new buttons are already on the message
			// (the test sees them), but the bot is still waiting for the answer
			t.discord.slowResponses.set(
				"POST /interactions/:interaction/:token/callback",
				400,
			);
			const move = await click(g.msg, s.alice, idOf(g.rows, "↑"));
			expect(move.type).toBe(7);
			// alice clicks ↑ again on the new message right away: it's bob's move now
			const refused = await click(
				g.msg,
				s.alice,
				idOf(rowsOf(move.data), "↑"),
			);
			expect(
				t.discord.redact(textOf(refused.data)),
			).toMatchInlineSnapshot(
				`"<:error:0> It's <@<user:bob>>'s turn. Wait for them to move."`,
			);
		});

		it("a double click on two moves: the first counts, the second redraws the board", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			t.discord.slowResponses.set(
				"POST /interactions/:interaction/:token/callback",
				300,
			);
			// alice clicks ↑ and, before the message has changed, ↗️ on the same buttons
			const first = t.discord.clickButton(
				g.msg,
				s.alice,
				idOf(g.rows, "↑"),
			);
			const second = t.discord.clickButton(
				g.msg,
				s.alice,
				idOf(g.rows, "↗️"),
			);
			const [r1, r2] = await Promise.all([
				t.discord.waitForInteractionResponse(first),
				t.discord.waitForInteractionResponse(second),
			]);
			expect(r1.type).toBe(7);
			expect(r2.type).toBe(7);
			expect(textOf(r2.data)).toBe(textOf(r1.data));
			// one move was saved, not two over each other
			const game = await lastGame("PS2");
			expect(game.stage).toBe(2); // joined (1), alice's ↑ (2)
		});
	});

	// ---------------------------------------------------------------- paper soccer

	describe("paper soccer", () => {
		it("join → move → give up", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			expect(t.discord.redact(textOf(g.r.data))).toMatchInlineSnapshot(`
				"### Paper Soccer
				It's <@<user:alice>>'s turn (⬆️).
				⬛⬛⬛<:ps_00101000:0><:ps_00011000:0>
				<:ps_00101000:0><:ps_00001000:0><:ps_00001000:0><:ps_00000000:0><:ps_00000000:0><:ps_00001000:0><:ps_00001000:0><:ps_00011000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000002:0><:ps_00000001:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000004:0><:ps_00000003:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_01100000:0><:ps_01000000:0><:ps_01000000:0><:ps_00000000:0><:ps_00000000:0><:ps_01000000:0><:ps_01000000:0><:ps_01010000:0>
				⬛⬛⬛<:ps_01100000:0><:ps_01010000:0>
				-# ⬆️ <@<user:alice>> vs ⬇️ <@<user:bob>>
				-# Press an arrow to move the ball along a new line. A point that has a line already gives you another move."
			`);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "↖ | ↑ | ↗️",
				  "← | ·(off) | →",
				  "↙ | ↓ | ↘",
				  "Rules | Give Up",
				]
			`);

			let r = await click(g.msg, s.alice, idOf(g.rows, "↑"));
			expect(r.type).toBe(7);
			r = await click(g.msg, s.bob, idNamed(rowsOf(r.data), "give_up"));
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Paper Soccer
				🏆 <@<user:alice>> won: <@<user:bob>> gave up.
				⬛⬛⬛<:ps_00101000:0><:ps_00011000:0>
				<:ps_00101000:0><:ps_00001000:0><:ps_00001000:0><:ps_00000000:0><:ps_00000000:0><:ps_00001000:0><:ps_00001000:0><:ps_00011000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000002:0><:ps_00000001:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010004:0><:ps_00100003:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_00100000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00000000:0><:ps_00010000:0>
				<:ps_01100000:0><:ps_01000000:0><:ps_01000000:0><:ps_00000000:0><:ps_00000000:0><:ps_01000000:0><:ps_01000000:0><:ps_01010000:0>
				⬛⬛⬛<:ps_01100000:0><:ps_01010000:0>
				-# ⬆️ <@<user:alice>> vs ⬇️ <@<user:bob>>"
			`);
		});
	});

	describe("paper soccer rules", () => {
		it("the second player's line", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			const r = await click(g.msg, s.carol, idNamed(g.rows, "rules"));
			expect(t.discord.redact(textOf(r.data))).toContain(
				"⬇️ <@<user:bob>> wins by getting the ball to the **bottom** of the screen.",
			);
		});
	});

	// ---------------------------------------------------------------- circle game

	describe("circle game", () => {
		it("join → take circles → last circle wins", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!circlegame");
			expect(t.discord.redact(g.joining.content)).toMatchInlineSnapshot(
				`
				"### Circle Game
				<@<user:alice>> wants to play. Anyone can join.
				-# Take circles from one row in turn. Whoever takes the last one wins."
			`,
			);
			expect(t.discord.redact(textOf(g.r.data))).toMatchInlineSnapshot(`
				"### Circle Game
				It's <@<user:alice>>'s turn (🟦).
				-# 🟦 <@<user:alice>> vs 🟩 <@<user:bob>>
				-# Take circles from one row: a button's number is how many it takes. Whoever takes the last circle wins."
			`);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "·1 | Give Up",
				  "·2 | ·1",
				  "·3 | ·2 | ·1",
				  "·4 | ·3 | ·2 | ·1",
				  "·5 | ·4 | ·3 | ·2 | ·1",
				]
			`);

			// X = alice, O = bob. Take whole rows, bottom up; alice takes the last one.
			let rows = g.rows;
			let r: any;
			const moves: [FakeUser, string][] = [
				[s.alice, "C,5,4"],
				[s.bob, "C,4,3"],
				[s.alice, "C,3,2"],
				[s.bob, "C,2,1"],
				[s.alice, "C,1,0"],
			];
			for (const [who, key] of moves) {
				r = await click(g.msg, who, idNamed(rows, key));
				expect(r.type).toBe(7);
				rows = rowsOf(r.data);
			}
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`
				"### Circle Game
				🏆 <@<user:alice>> won: took the last circle.
				-# 🟦 <@<user:alice>> vs 🟩 <@<user:bob>>"
			`,
			);
			expect(labelRows(rows)).toMatchInlineSnapshot(`
				[
				  "·(off)",
				  "·(off) | ·(off)",
				  "·(off) | ·(off) | ·(off)",
				  "·(off) | ·(off) | ·(off) | ·(off)",
				  "·(off) | ·(off) | ·(off) | ·(off) | ·(off)",
				  "Rematch",
				]
			`);
		});

		it("the other player clicking out of turn is told it's not their turn", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!circlegame");
			const r = await click(g.msg, s.bob, idNamed(g.rows, "C,1,4"));
			expect(t.discord.redact(textOf(r.data))).toBe(
				"<:error:0> It's <@<user:alice>>'s turn. Wait for them to move.",
			);
		});
	});

	// ---------------------------------------------------------------- calculator

	describe("calculator", () => {
		it("12 + 3 = 15, then ^2", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!calculator");
			expect(g.content).toBe("```\n0\n```");
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "xʸ(off) | ± | ⌫ | AC",
				  "7 | 8 | 9 | ÷(off)",
				  "4 | 5 | 6 | ×(off)",
				  "1 | 2 | 3 | -(off)",
				  "0 | . | =(off) | +(off)",
				]
			`);

			let rows = g.rows;
			const press = async (label: string, who = s.alice) => {
				const r = await click(g.msg, who, idOf(rows, label));
				expect(r.type).toBe(7);
				rows = rowsOf(r.data);
				return textOf(r.data);
			};
			await press("1");
			expect(await press("2")).toBe("```\n12\n```");
			expect(await press("+")).toBe("```\n12 + 0\n```");
			expect(await press("3")).toBe("```\n12 + 3\n```");
			expect(await press("=")).toBe("```\n+ 3 = 15\n```");
			expect(await press("xʸ")).toMatchInlineSnapshot(`
				"\`\`\`
				= 15 ^ 0
				\`\`\`"
			`);
			expect(await press("2")).toMatchInlineSnapshot(`
				"\`\`\`
				= 15²
				\`\`\`"
			`);
			expect(await press("=")).toMatchInlineSnapshot(`
				"\`\`\`
				^ 2 = 225
				\`\`\`"
			`);
			expect(await press("⌫")).toMatchInlineSnapshot(`
				"\`\`\`
				^ 2 = 22
				\`\`\`"
			`);
			expect(await press("AC")).toBe("```\n0\n```");
		});

		it("only the player can press their calculator", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!calculator");
			const r = await click(g.msg, s.bob, idOf(g.rows, "7"));
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> Only <@<user:alice>> can press this calculator's buttons. To get your own, use </play:<id>>."`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
			// the player still can
			const mine = await click(g.msg, s.alice, idOf(g.rows, "7"));
			expect(textOf(mine.data)).toBe("```\n7\n```");
		});

		it("a calculator posted before the check (no player stored) still answers anyone", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!calculator");
			const id = parseInt(
				/#E\|CALC\|(\w+)\|/.exec(
					g.rows[0]!.components[0]!.custom_id!,
				)![1]!,
				36,
			);
			await t.bot.query("update elements set state = ? where id = ?", [
				JSON.stringify({ current: "" }),
				id,
			]);
			const r = await click(g.msg, s.bob, idOf(g.rows, "7"));
			expect(textOf(r.data)).toBe("```\n7\n```");
		});

		it("= with nothing to calculate is disabled; clicking it anyway errors", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!calculator");
			expect(
				buttonsOf(g.rows).find((b) => b.label === "=")!.disabled,
			).toBe(true);
			const r = await click(g.msg, s.alice, idOf(g.rows, "="));
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> There is nothing to calculate."`,
			);
		});

		it("dividing by zero", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!calculator");
			let rows = g.rows;
			let content = "";
			for (const label of ["1", "÷", "0", "="]) {
				const r = await click(g.msg, s.alice, idOf(rows, label));
				rows = rowsOf(r.data);
				content = textOf(r.data);
			}
			expect(content).toMatchInlineSnapshot(`
				"\`\`\`
				÷ 0 = Infinity
				\`\`\`"
			`);
		});
	});

	// ---------------------------------------------------------------- goi

	describe("goi (Getting Over It)", () => {
		it("renders the start level; moving adds an event (outcomes are random)", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!goi");
			expect(t.discord.redact(g.content)).toMatchInlineSnapshot(`
				"### Getting Over It
				<:sky:0><:sky:0><:sky:0><:sky:0>
				<:sky:0>🌲<:normalcharacter:0><:tree:0>
				<:ocean:0><:sand:0><:sand:0><:sand:0>
				-# <@<user:alice>> climbs: press an arrow to move."
			`);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "← | ↑ | →",
				]
			`);
			const move = buttonsOf(g.rows).find((b) => !b.disabled)!;
			const r = await click(g.msg, s.alice, move.custom_id!);
			expect(r.type).toBe(7);
			expect(textOf(r.data)).toMatch(/\n-# 1 - .+\n/);
		});

		it("only the player can move", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!goi");
			const move = buttonsOf(g.rows).find((b) => !b.disabled)!;
			const r = await click(g.msg, s.bob, move.custom_id!);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> Only <@<user:alice>> can play this game. To start your own, use </play:<id>>."`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
		});
	});

	// ---------------------------------------------------------------- battleship

	describe("battleship boards from before the game was finished (board setup only)", () => {
		/** A setup board as ip!battleship posted it then, drawn by a press on it. */
		async function legacyBoard(s: ReturnType<typeof setup>) {
			const board = () => ({
				w: 10,
				h: 10,
				tiles: Array.from({ length: 10 }, () =>
					Array.from({ length: 10 }, () => ({
						ship: 0,
						attacked: false,
					})),
				),
			});
			const state = JSON.stringify({
				your_board: board(),
				their_board: board(),
				initiator: s.alice.id,
				crosshair: {},
				who: "your_board",
				ships: [false, true, true, true, true, true],
			});
			await t.bot.query(
				"insert into elements (kind, stage, state, last_used) values ('BTTL', 0, ?, ?)",
				[state, Date.now()],
			);
			const { id } = (
				await t.bot.query<{ id: number | string }>(
					"select max(id) as id from elements where kind = 'BTTL'",
				)
			)[0]!;
			// a message with a button the board doesn't have: it draws itself again
			const redraw = `#0#GAME|${Number(id).toString(36)}|BTTL|0|redraw`;
			const msg = t.discord.botMessageWith(s.general, [redraw]);
			const r = await click(msg, s.alice, redraw);
			expect(r.type).toBe(7);
			return {
				msg,
				content: textOf(r.data),
				rows: rowsOf(r.data),
			};
		}

		it("place the carrier", async () => {
			const s = setup();
			const g = await legacyBoard(s);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "Go to their board | Place Ship(off) | Ready(off)",
				  "A | B | C | D | E",
				  "F | G | H | I | J",
				  "1 | 2 | 3 | 4 | 5",
				  "6 | 7 | 8 | 9 | 0",
				]
			`);
			expect(g.content).toMatchInlineSnapshot(`
				".
				🟦🇦​🇧​🇨​🇩​🇪​🇫​🇬​🇭​🇮​🇯​
				1️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
				2️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
				3️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
				4️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
				5️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
				6️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
				7️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
				8️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
				9️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
				0️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦"
			`);

			let rows = g.rows;
			const press = async (key: string, who = s.alice) => {
				const r = await click(g.msg, who, idNamed(rows, key));
				if (r.type === 7) rows = rowsOf(r.data);
				return r;
			};
			// crosshair at A1
			await press("NUM,x,0");
			await press("NUM,y,0");
			expect(
				buttonsOf(rows).find((b) => b.label === "Place Ship")!.disabled,
			).toBe(false);
			await press("SHIPS");
			expect(labelRows(rows)).toMatchInlineSnapshot(`
				[
				  "< Back",
				  "🟫🟫🟫🟫🟫 | 🟩🟩🟩🟩 | 🟧🟧🟧 | 🟪🟪🟪 | 🟥🟥",
				  "←(off) | ↓(off) | ↑(off) | →(off)",
				]
			`);
			await press("SHIP,1");
			const r = await press("PUT1,0");
			expect(r.type).toBe(7);
			expect(textOf(r.data).split("\n")[2]).toMatchInlineSnapshot(
				`"1️⃣🟫🟫🟫🟫🟫🟦🟦🟦🟦🟦"`,
			);
			expect(
				(await savedGame(t.bot, rowsOf(r.data))).state.ships,
			).toEqual([false, false, true, true, true, true]);
		});

		it("other users can't touch your board", async () => {
			const s = setup();
			const g = await legacyBoard(s);
			const r = await click(g.msg, s.bob, idNamed(g.rows, "NUM,x,0"));
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> This isn't your game."`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
		});
	});
});
