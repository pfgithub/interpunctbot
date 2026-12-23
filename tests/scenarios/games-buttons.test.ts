// Button games other than battleship (games-battleship.test.ts): tic tac toe, connect4, checkers,
// ultimate / infinite tic tac toe, paper soccer, circle game, calculator, and battleship's
// old setup-only boards. All of them store their state in the `elements` table and redraw
// the message with an UPDATE_MESSAGE (type 7) response.

import { describe, expect, it, vi } from "vitest";
import { parseCustomId } from "../../src/bot/framework/elements/custom-id";
import { stripPosition } from "../../src/bot/framework/message";
import { useBot, dbJson, type BotProcess } from "../harness/bot";
import { forfeitGame, pressComponent } from "../harness/conversation";
import { ROUTES } from "../../sim/fake-discord/route-names";
import {
	buttonsOf,
	idNamed,
	idOf,
	labelRows,
	partsOf,
	rowsOf,
	textOf,
	type FlatRow,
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

/** The stored row of the element whose buttons `rows` are. */
function rowIdOf(rows: FlatRow[]): number {
	for (const b of buttonsOf(rows)) {
		const key = b.custom_id && parseCustomId(stripPosition(b.custom_id));
		if (key) return key.id;
	}
	throw new Error("no element buttons");
}

describe("button games", () => {
	const t = useBot();

	function setup() {
		t.discord.redactTimes = true;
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

	/**
	 * Presses the buttons `moves` names by label in turn on the game's message ("a3 b↗":
	 * alice's 3, then bob's ↗; "↩" is Other board), each answered with the game redrawn.
	 * The game's text after each press.
	 */
	async function play(
		msg: FakeMessage,
		rows: ReturnType<typeof rowsOf>,
		moves: string,
		players: { a: FakeUser; b: FakeUser },
	): Promise<string[]> {
		const texts: string[] = [];
		for (const move of moves.split(" ")) {
			const label = move.slice(1) === "↩" ? "Other board" : move.slice(1);
			const r = await click(
				msg,
				move.startsWith("a") ? players.a : players.b,
				idOf(rows, label),
			);
			expect(r.type, move).toBe(7);
			rows = rowsOf(r.data);
			texts.push(t.discord.redact(textOf(r.data)));
		}
		return texts;
	}

	/**
	 * `user` presses Give Up on the game's message and confirms it (forfeitGame); the game's
	 * message after it, as a press's answer that redrew it would have it.
	 */
	async function giveUp(msg: FakeMessage, user: FakeUser) {
		const { answer } = await forfeitGame(
			t.discord,
			msg,
			user,
			idNamed(msg, "give_up"),
		);
		expect(answer.type).toBe(7);
		return {
			type: 7,
			data: { content: msg.content, components: msg.components },
		};
	}

	/** The colour of a message's first box's bar. */
	const accentOf = (body: { components?: unknown[] }) =>
		(body.components as { accent_color?: number }[] | undefined)?.[0]
			?.accent_color;

	/** A game's status line: whose turn it is, or how it ended. */
	const statusLine = (text: string) => text.split("\n")[1];

	/** Join your own game: the copy only you see, started with you as both players. */
	async function againstYourself(s: ReturnType<typeof setup>, cmd: string) {
		const g = await command(s.general, s.alice, cmd);
		const join = t.discord.clickButton(
			g.msg,
			s.alice,
			idNamed(g.rows, "join"),
		);
		const r = await t.discord.waitForInteractionResponse(join);
		const msg = t.discord.replyMessage(join);
		const started = await click(
			msg,
			s.alice,
			rowsOf(r.data)[0]!.components[0]!.custom_id!,
		);
		expect(started.type).toBe(7);
		return { msg, rows: rowsOf(started.data) };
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
				const r = await giveUp(g.msg, s.bob);
				expect(r.type).toBe(7);
				expect(t.discord.redact(textOf(r.data))).toMatch(
					/<@<user:alice>> won/,
				);
			},
		);
	});

	describe("a player who stopped playing", () => {
		/** Moves the game's last move back `ms`, as if nobody had pressed since. */
		async function idleFor(rows: FlatRow[], ms: number) {
			const [row] = await t.bot.query<{
				id: number | string;
				state: string;
			}>("select id, state from elements where id = ?", [rowIdOf(rows)]);
			const state = dbJson<{ moved: number }>(row!.state);
			state.moved -= ms;
			await t.bot.query("update elements set state = ? where id = ?", [
				JSON.stringify(state),
				row!.id,
			]);
		}

		it("after a day without their move, the other player can claim the win", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!tictactoe");
			const moved = await click(g.msg, s.alice, idNamed(g.rows, "T,1,1"));
			const rows = rowsOf(moved.data);
			await idleFor(rows, 25 * 60 * 60 * 1000);
			// a press out of turn offers the claim
			const { offer, answer } = await forfeitGame(
				t.discord,
				g.msg,
				s.alice,
				idNamed(rows, "T,0,0"),
				"claim",
			);
			expect(offer.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(t.discord.redact(textOf(offer.data))).toBe(
				"<@<user:bob>> hasn't moved since <t:…:R>, so you can claim the win.",
			);
			expect(labelRows(rowsOf(offer.data))).toEqual(["Claim the win"]);
			expect(textOf(answer.data)).toBe("You claimed the win.");
			expect(t.discord.redact(textOf(g.msg)).split("\n")[1]).toBe(
				"🏆 <@<user:alice>> won: <@<user:bob>> stopped playing.",
			);
		});

		it("a claim after they moved again: the game goes on", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!tictactoe");
			const moved = await click(g.msg, s.alice, idNamed(g.rows, "T,1,1"));
			const rows = rowsOf(moved.data);
			await idleFor(rows, 25 * 60 * 60 * 1000);
			const ix = t.discord.clickButton(
				g.msg,
				s.alice,
				idNamed(rows, "T,0,0"),
			);
			await t.discord.waitForInteractionResponse(ix);
			const offer = t.discord.replyMessage(ix);
			await click(g.msg, s.bob, idNamed(rows, "T,0,0"));
			const r = await click(offer, s.alice, idNamed(offer, "claim"));
			expect(t.discord.redact(textOf(r.data))).toContain(
				"The other player moved since, so the game goes on.",
			);
			expect(t.discord.redact(textOf(g.msg)).split("\n")[1]).toBe(
				"It's <@<user:alice>>'s turn (<:ttt_x:0>).",
			);
		});

		it("before a day, a press out of turn says when the claim opens", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			const r = await click(g.msg, s.bob, idOf(g.rows, "4"));
			expect(t.discord.redact(textOf(r.data))).toBe(
				"<:error:0> It's <@<user:alice>>'s turn. Wait for them to move. If they haven't moved <t:…:R>, you can claim the win.",
			);
		});
	});

	describe("a lobby nobody joins", () => {
		it("closes after 15 minutes", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!connect4");
			const id = rowIdOf(g.rows);
			// the closing is stored once the lobby is posted
			await vi.waitFor(async () =>
				expect(
					await t.bot.query(
						"select id from timed_events where key = ?",
						[`GAME_LOBBY:${id}`],
					),
				).toHaveLength(1),
			);
			const mark = t.discord.mark();
			// the bot restarts; while it is down, the 15 minutes pass
			await t.bot.restart(async () => {
				await t.bot.query(
					"update timed_events set due_at = ? where key = ?",
					[Date.now() - 1000, `GAME_LOBBY:${id}`],
				);
			});
			await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.editMessage &&
					c.params.message === g.msg.id,
				{ after: mark },
			);
			expect(t.discord.redact(textOf(g.msg))).toBe(
				"### Connect 4\nNobody joined in time.",
			);
			expect(labelRows(rowsOf(g.msg))).toEqual(["Post again"]);
			// Post again opens a new lobby by the presser, which the closed one then links to
			const again = await click(g.msg, s.bob, idNamed(g.msg, "again"));
			expect(again.type).toBe(7);
			expect(labelRows(rowsOf(again.data))).toEqual([
				"Go to the new game",
			]);
			const lobby = t.discord.botMessagesIn(s.general).at(-1)!;
			expect(t.discord.redact(textOf(lobby)).split("\n")[1]).toBe(
				"<@<user:bob>> wants to play. Anyone can join.",
			);
			expect(rowsOf(again.data)[0]!.components[0]!.url).toBe(
				`https://discord.com/channels/${s.guild.id}/${s.general.id}/${lobby.id}`,
			);
		});

		it("a Join after it closed, before the bot closed it, is too late", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!connect4");
			const [row] = await t.bot.query<{
				id: number | string;
				state: string;
			}>("select id, state from elements where id = ?", [
				rowIdOf(g.rows),
			]);
			const state = dbJson<{ opened: number }>(row!.state);
			state.opened -= 16 * 60 * 1000;
			await t.bot.query("update elements set state = ? where id = ?", [
				JSON.stringify(state),
				row!.id,
			]);
			const mark = t.discord.mark();
			const r = await click(g.msg, s.bob, idNamed(g.rows, "join"));
			// the message shows the lobby closed, and the Join is told why
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toBe(
				"### Connect 4\nNobody joined in time.",
			);
			const why = await t.discord.waitForCall(
				(c) => c.route === "POST /webhooks/:app/:token",
				{ after: mark },
			);
			expect(t.discord.redact(why.body.content)).toBe(
				"<:error:0> Nobody joined in time, so this game closed. To start a game of your own, use </play:<id>>.",
			);
			expect(why.body.flags & EPHEMERAL).toBe(EPHEMERAL);
		});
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
				-# Closes <t:…:R> if nobody joins.
				- Take turns dropping a piece into a column. It falls to the lowest empty space.
				- Four of your pieces in a row (across, down or diagonally) win.
				- A full board with no four in a row is a tie."
			`,
			);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "Join | Cancel",
				]
			`);
		});

		it("the rules are a part at the bottom of the lobby and the board", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!connect4");
			const rules = {
				label: "Rules",
				description: "Get four in a row, in any direction.",
				text: "- Take turns dropping a piece into a column. It falls to the lowest empty space.\n- Four of your pieces in a row (across, down or diagonally) win.\n- A full board with no four in a row is a tie.",
			};
			expect(partsOf(g.msg)).toEqual([rules]);
			const joined = await click(g.msg, s.bob, idNamed(g.rows, "join"));
			expect(joined.type).toBe(7);
			expect(partsOf(joined.data)).toEqual([rules]);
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
			expect(labelRows(rowsOf(r.data))).toEqual(["Post again"]);
			// grey: nobody plays it
			expect(accentOf(r.data)).toBe(0x80848e);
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
				-# Closes <t:…:R> if nobody joins.
				- Take turns putting your mark on an empty square.
				- Three of your marks in a row (across, down or diagonally) win.
				- A full board with no three in a row is a tie."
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
				It's <@<user:alice>>'s turn (<:ttt_x:0>).
				-# <:ttt_x:0> <@<user:alice>> vs <:ttt_o:0> <@<user:bob>>
				-# Press an empty square to put your mark there.
				-# Last move <t:…:R>
				- Take turns putting your mark on an empty square.
				- Three of your marks in a row (across, down or diagonally) win.
				- A full board with no three in a row is a tie."
			`,
			);
			let rows = rowsOf(r.data);
			expect(labelRows(rows)).toMatchInlineSnapshot(`
				[
				  "· | · | ·",
				  "· | · | ·",
				  "· | · | · | ⋯(Give up)",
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
				-# <:ttt_x:0> <@<user:alice>> vs <:ttt_o:0> <@<user:bob>>
				- Take turns putting your mark on an empty square.
				- Three of your marks in a row (across, down or diagonally) win.
				- A full board with no three in a row is a tie."
			`,
			);
			expect(labelRows(rows)).toMatchInlineSnapshot(`
				[
				  ":ttt_x:(off) | :ttt_x:(off) | :ttt_x:(off)",
				  ":ttt_o:(off) | :ttt_o:(off) | ·(off)",
				  "·(off) | ·(off) | ·(off)",
				  "Rematch",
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
				"It's <@<user:alice>>'s turn (<:ttt_x:0>).",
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
				`"<:error:0> It's <@<user:alice>>'s turn. Wait for them to move. If they haven't moved <t:…:R>, you can claim the win."`,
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
			await click(g.msg, s.bob, idNamed(g.rows, "join"));
			const r = await giveUp(g.msg, s.alice);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`
				"### Tic Tac Toe
				🏆 <@<user:bob>> won: <@<user:alice>> gave up.
				-# <:ttt_x:0> <@<user:alice>> vs <:ttt_o:0> <@<user:bob>>
				- Take turns putting your mark on an empty square.
				- Three of your marks in a row (across, down or diagonally) win.
				- A full board with no three in a row is a tie."
			`,
			);
		});
	});

	describe("tic tac toe: the end", () => {
		it("a full board without three in a row is a tie", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!tictactoe");
			let rows = g.rows;
			let r: any;
			for (const [who, tile] of [
				[s.alice, "T,0,0"],
				[s.bob, "T,1,0"],
				[s.alice, "T,2,0"],
				[s.bob, "T,1,1"],
				[s.alice, "T,0,1"],
				[s.bob, "T,2,1"],
				[s.alice, "T,1,2"],
				[s.bob, "T,0,2"],
				[s.alice, "T,2,2"],
			] as const) {
				r = await click(g.msg, who, idNamed(rows, tile));
				expect(r.type).toBe(7);
				rows = rowsOf(r.data);
			}
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Tic Tac Toe
				It's a tie: all spaces filled.
				-# <:ttt_x:0> <@<user:alice>> vs <:ttt_o:0> <@<user:bob>>
				- Take turns putting your mark on an empty square.
				- Three of your marks in a row (across, down or diagonally) win.
				- A full board with no three in a row is a tie."
			`);
			// grey for a tie; the player to move's colour before it
			expect(accentOf(r.data)).toBe(0x80848e);
			expect(accentOf(g.r.data)).toBe(0x5865f2);
		});

		it("a taken square can't be pressed", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!tictactoe");
			const r = await click(g.msg, s.alice, idNamed(g.rows, "T,1,1"));
			expect(labelRows(rowsOf(r.data))).toEqual([
				"· | · | ·",
				"· | :ttt_x:(off) | ·",
				"· | · | · | ⋯(Give up)",
			]);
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
				-# Press a column's number to drop your piece into it.
				-# Last move <t:…:R>
				- Take turns dropping a piece into a column. It falls to the lowest empty space.
				- Four of your pieces in a row (across, down or diagonally) win.
				- A full board with no four in a row is a tie."
			`);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "1 | 2 | 3 | 4",
				  "5 | 6 | 7 | ⋯(Give up)",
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
				-# <:e_r:0> <@<user:alice>> vs <:e_y:0> <@<user:bob>>
				- Take turns dropping a piece into a column. It falls to the lowest empty space.
				- Four of your pieces in a row (across, down or diagonally) win.
				- A full board with no four in a row is a tie."
			`);
			expect(labelRows(rowsOf(r.data))).toEqual(["Rematch"]);
			expect(
				(await savedGame(t.bot, rowsOf(r.data))).state.state.status.s,
			).toBe("winner");
		});

		it("moving out of turn", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			const r = await click(g.msg, s.bob, idOf(g.rows, "4"));
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> It's <@<user:alice>>'s turn. Wait for them to move. If they haven't moved <t:…:R>, you can claim the win."`,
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
			const r = await giveUp(g.msg, s.alice);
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
				-# <:e_r:0> <@<user:alice>> vs <:e_y:0> <@<user:bob>>
				- Take turns dropping a piece into a column. It falls to the lowest empty space.
				- Four of your pieces in a row (across, down or diagonally) win.
				- A full board with no four in a row is a tie."
			`);
		});

		it("clicking after the game is over", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			// bob's client still shows the board before alice gave up
			const playing = t.discord.olderRender(g.msg);
			const over = await giveUp(g.msg, s.alice);
			// the rules stay on a finished game
			expect(partsOf(over.data).map((p) => p.label)).toEqual(["Rules"]);
			// a stale move button redraws the finished game
			const stale = await click(playing, s.bob, idOf(g.rows, "3"));
			expect(stale.type).toBe(7);
			expect(textOf(stale.data)).toBe(textOf(over.data));
		});
	});

	describe("connect4: the end", () => {
		it("a full board without four in a row is a tie", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			const texts = await play(
				g.msg,
				g.rows,
				"a3 b4 a2 b3 a3 b1 a5 b1 a1 b1 a7 b1 a4 b2 a7 b4 a7 b7 a6 b1 a3 b7 a2 b3 a4 b4 a3 b6 a6 b5 a7 b5 a5 b6 a5 b2 a5 b6 a2 b6 a2 b4",
				{ a: s.alice, b: s.bob },
			);
			expect(statusLine(texts.at(-1)!)).toMatchInlineSnapshot(
				`"It's a tie: the board is full."`,
			);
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
				-# Press a piece's number to pick it, then an arrow to move it.
				-# Last move <t:…:R>
				- Pieces move one square diagonally forward, onto an empty square.
				- Jump over the other player's piece onto the empty square behind it to capture it. A piece that can jump has to, and it keeps jumping while it can.
				- A piece that reaches the far side becomes a king, which also moves backward.
				- Capture every piece of the other player to win."
			`);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "↖(off) | ↗(off)",
				  "↙(off) | ↘(off) | ⋯(Give up)",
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
				-# Press a piece's number to pick it, then an arrow to move it.
				-# Last move <t:…:R>
				- Pieces move one square diagonally forward, onto an empty square.
				- Jump over the other player's piece onto the empty square behind it to capture it. A piece that can jump has to, and it keeps jumping while it can.
				- A piece that reaches the far side becomes a king, which also moves backward.
				- Capture every piece of the other player to win."
			`);

			// bob, whose turn it is, gives up
			r = await giveUp(g.msg, s.bob);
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
				-# <:rt:0> <@<user:alice>> vs <:bt:0> <@<user:bob>>
				- Pieces move one square diagonally forward, onto an empty square.
				- Jump over the other player's piece onto the empty square behind it to capture it. A piece that can jump has to, and it keeps jumping while it can.
				- A piece that reaches the far side becomes a king, which also moves backward.
				- Capture every piece of the other player to win."
			`);
			expect(labelRows(rowsOf(r.data))).toEqual(["Rematch"]);
		});
	});

	describe("checkers: the end", () => {
		it("capturing every piece wins; a piece that can capture again jumps again", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!checkers");
			const texts = await play(
				g.msg,
				g.rows,
				"a3 a↗ b1 b↙ a1 a↘ b4 b↙ a3 a↘ b6 b↖ aC a↗ b7 b↙ aC a↗ bA b↙ a1 a↗ bA b↖ a9 a↘ b8 b↖ a1 a↘ a↘ b5 b↙ aC a↗ b3 b↙ a1 a↙ bC b↖ a7 a↘ bC b↖ a6 a↘ b3 b↖ a5 a↘ b2 b↙ aC a↖ a↙ a↘ bB b↙ a5 a↗ bB b↖ a6 a↘",
				{ a: s.alice, b: s.bob },
			);
			expect(statusLine(texts.at(-1)!)).toMatchInlineSnapshot(
				`"🏆 <@<user:alice>> won: captured every piece."`,
			);
			// after a capture that can go on, the same player jumps again
			expect(
				texts.filter((text) =>
					text.includes(
						"\n-# Press an arrow to jump again with the same piece.\n",
					),
				),
			).toHaveLength(3);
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
				-# Press a board's number to pick the board to play in.
				-# Last move <t:…:R>
				- On your turn, pick the board to play in (when you have a choice), then a square on it.
				- Three in a row on a small board wins that board.
				- Three won boards in a row (across, down or diagonally) win the game.
				- The square you play on decides which board the other player plays in next."
			`);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "1 | 2 | 3",
				  "4 | 5 | 6",
				  "7 | 8 | 9",
				  "Other board(off) | ⋯(Give up)",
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
				  "Other board | ⋯(Give up)",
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
				-# Press a square's number to play in the board outlined in yellow.
				-# Last move <t:…:R>
				- On your turn, pick the board to play in (when you have a choice), then a square on it.
				- Three in a row on a small board wins that board.
				- Three won boards in a row (across, down or diagonally) win the game.
				- The square you play on decides which board the other player plays in next."
			`);

			r = await giveUp(g.msg, s.bob);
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
				-# ❎ <@<user:alice>> vs 🅾️ <@<user:bob>>
				- On your turn, pick the board to play in (when you have a choice), then a square on it.
				- Three in a row on a small board wins that board.
				- Three won boards in a row (across, down or diagonally) win the game.
				- The square you play on decides which board the other player plays in next."
			`);
		});

		it("the bar shows the colour of the player to move, then gold for a win", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!uttt");
			// x is green, o red, as their marks on the board
			expect(accentOf(g.r.data)).toBe(0x23a55a);
			const picked = await click(g.msg, s.alice, idOf(g.rows, "5"));
			const moved = await click(
				g.msg,
				s.alice,
				idOf(rowsOf(picked.data), "5"),
			);
			expect(accentOf(moved.data)).toBe(0xda373c);
			const over = await giveUp(g.msg, s.bob);
			expect(accentOf(over.data)).toBe(0xf0b232);
		});
	});

	describe("ultimate tic tac toe: the end", () => {
		it("three small boards in a row win", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!ultimatetictactoe");
			const texts = await play(
				g.msg,
				g.rows,
				"a7 a2 b2 a7 b5 a7 b7 a4 b2 a9 b8 a9 b3 a9 b5 a4 b3 a6 b7 a6 b8 a8 b2 a8 b6 a4 b8 a3 b4 a4 b5 a9 b6 a5 b5 a1 b7 a1 b8 a7",
				{ a: s.alice, b: s.bob },
			);
			expect(statusLine(texts.at(-1)!)).toMatchInlineSnapshot(
				`"🏆 <@<user:alice>> won: three boards in a row."`,
			);
		});

		it("no small board left to win is a tie", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!ultimatetictactoe");
			const texts = await play(
				g.msg,
				g.rows,
				"a9 a8 b1 a6 b3 a4 b4 a8 b5 a2 b3 a5 b5 a9 b4 a7 b3 a7 b9 a9 b2 a1 b1 a8 b7 a6 b1 a2 b6 a2 b9 a5 b1 a3 b3 a6 b4 a1 b4 a2 b5 b8 a2 b8 b4 a3 b5 b↩ b5 b4 a1 a7 b1 a9 b6 a6 b5 a7 b2 a5 a6 b9 a3 b9 b7 a9 a↩ a9 a1 b5 b3",
				{ a: s.alice, b: s.bob },
			);
			expect(statusLine(texts.at(-1)!)).toMatchInlineSnapshot(
				`"It's a tie: no board left to win."`,
			);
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
				-# Closes <t:…:R> if nobody joins.
				- Take turns putting your mark in the 3×3 area in the middle.
				- The square you play on becomes the middle of the next move, so the board never runs out.
				- Three of your marks in a row win.
				- A middle with no empty square left is a tie."
			`,
			);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "Join | Cancel",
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
				-# Press an empty square in the middle to put your mark there. Your mark becomes the middle of the next move.
				-# Last move <t:…:R>
				- Take turns putting your mark in the 3×3 area in the middle.
				- The square you play on becomes the middle of the next move, so the board never runs out.
				- Three of your marks in a row win.
				- A middle with no empty square left is a tie."
			`);
			expect(labelRows(rowsOf(r.data))).toMatchInlineSnapshot(`
				[
				  "·(off) | ·(off) | ·(off) | ·(off) | ·(off)",
				  "·(off) | · | · | · | ·(off)",
				  "·(off) | · | · | · | ·(off)",
				  "·(off) | · | · | · | ·(off)",
				  "·(off) | ·(off) | ·(off) | ·(off) | ·(off)",
				  "⋯(Give up)",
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
				-# Press an empty square in the middle to put your mark there. Your mark becomes the middle of the next move.
				-# Last move <t:…:R>
				- Take turns putting your mark in the 3×3 area in the middle.
				- The square you play on becomes the middle of the next move, so the board never runs out.
				- Three of your marks in a row win.
				- A middle with no empty square left is a tie."
			`);
			const rows = rowsOf(r.data);
			const notYourTurn = await click(
				g.msg,
				s.alice,
				idNamed(rows, "TILE,1,1"),
			);
			expect(t.discord.redact(textOf(notYourTurn.data))).toBe(
				"<:error:0> It's <@<user:bob>>'s turn. Wait for them to move. If they haven't moved <t:…:R>, you can claim the win.",
			);
			const outside = await click(
				g.msg,
				s.carol,
				idNamed(rows, "TILE,1,1"),
			);
			expect(t.discord.redact(textOf(outside.data))).toBe(
				"<:error:0> Only <@<user:alice>> and <@<user:bob>> can play this game. To start a game of your own, use </play:<id>>.",
			);
			// a taken square can't be pressed
			expect(
				buttonsOf(rows).find((b) => b.custom_id?.endsWith("|TILE,0,0"))
					?.disabled,
			).toBe(true);
			// either player can give up
			expect(buttonsOf(rows).some((b) => b.label === "Give up")).toBe(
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

	describe("infinite tic tac toe: no moves left", () => {
		it("every square around the last mark taken, without three in a row, is a tie", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!infinitetictactoe");
			let rows = g.rows;
			let r: any;
			const moves = [
				"-1,-1",
				"-1,-1",
				"1,0",
				"0,-1",
				"1,0",
				"1,0",
				"0,1",
				"-1,1",
				"1,0",
				"-1,-1",
			];
			for (const [i, tile] of moves.entries()) {
				r = await click(
					g.msg,
					i % 2 === 0 ? s.alice : s.bob,
					idNamed(rows, "TILE," + tile),
				);
				expect(r.type).toBe(7);
				rows = rowsOf(r.data);
			}
			expect(
				t.discord.redact(textOf(r.data)).split("\n")[1],
			).toMatchInlineSnapshot(`"It's a tie: no moves left."`);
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
				`"<:error:0> It's <@<user:bob>>'s turn. Wait for them to move. If they haven't moved <t:…:R>, you can claim the win."`,
			);
		});

		it("a double click on two moves: the first counts, the second redraws the board", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			t.discord.slowResponses.set(
				"POST /interactions/:interaction/:token/callback",
				300,
			);
			// alice clicks ↑ and, before the message has changed, ↗ on the same buttons
			const first = t.discord.clickButton(
				g.msg,
				s.alice,
				idOf(g.rows, "↑"),
			);
			const second = t.discord.clickButton(
				g.msg,
				s.alice,
				idOf(g.rows, "↗"),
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
				-# Press an arrow to move the ball along a new line. A point that has a line already gives you another move.
				-# Last move <t:…:R>
				- Take turns moving the ball one step, along a line that isn't drawn yet.
				- Landing on a point that already has a line gives you another move.
				- ⬆️ wins by getting the ball to the top end, ⬇️ to the bottom end. The arrows beside the players' names say who is which.
				- If you get the ball stuck, the other player wins."
			`);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "↖ | ↑ | ↗ | ⋯(Give up)",
				  "← | ·(off) | →",
				  "↙ | ↓ | ↘",
				]
			`);

			let r = await click(g.msg, s.alice, idOf(g.rows, "↑"));
			expect(r.type).toBe(7);
			r = await giveUp(g.msg, s.bob);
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
				-# ⬆️ <@<user:alice>> vs ⬇️ <@<user:bob>>
				- Take turns moving the ball one step, along a line that isn't drawn yet.
				- Landing on a point that already has a line gives you another move.
				- ⬆️ wins by getting the ball to the top end, ⬇️ to the bottom end. The arrows beside the players' names say who is which.
				- If you get the ball stuck, the other player wins."
			`);
		});
	});

	describe("paper soccer: the end", () => {
		it("getting the ball to your end wins", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			const texts = await play(g.msg, g.rows, "a↗ b↖ a↑ b↖ a↑ a↗", {
				a: s.alice,
				b: s.bob,
			});
			expect(statusLine(texts.at(-1)!)).toMatchInlineSnapshot(
				`"🏆 <@<user:alice>> won: scored a goal."`,
			);
		});

		it("getting the ball stuck loses", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			const texts = await play(g.msg, g.rows, "a↓ b→ a→ b↘ a↘ a↙ b↘", {
				a: s.alice,
				b: s.bob,
			});
			expect(statusLine(texts.at(-1)!)).toMatchInlineSnapshot(
				`"🏆 <@<user:alice>> won: <@<user:bob>> got the ball stuck."`,
			);
		});

		it("against yourself, getting the ball stuck: the other player got trapped", async () => {
			const s = setup();
			const g = await againstYourself(s, "ip!papersoccer");
			const texts = await play(g.msg, g.rows, "a↓ a→ a→ a↘ a↘ a↙ a↘", {
				a: s.alice,
				b: s.alice,
			});
			expect(statusLine(texts.at(-1)!)).toMatchInlineSnapshot(
				`"🏆 <@<user:alice>> won: other player got trapped."`,
			);
		});
	});

	describe("paper soccer rules", () => {
		it("the arrows by the players' names say which end each plays toward", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			expect(t.discord.redact(textOf(g.r.data))).toContain(
				"-# ⬆️ <@<user:alice>> vs ⬇️ <@<user:bob>>",
			);
			expect(partsOf(g.r.data)[0]!.text).toContain(
				"⬆️ wins by getting the ball to the top end, ⬇️ to the bottom end.",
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
				-# Closes <t:…:R> if nobody joins.
				- Take turns taking circles from one row, as many as you like.
				- A button's number is how many circles it takes.
				- Whoever takes the last circle wins."
			`,
			);
			expect(t.discord.redact(textOf(g.r.data))).toMatchInlineSnapshot(`
				"### Circle Game
				It's <@<user:alice>>'s turn (🟦).
				-# 🟦 <@<user:alice>> vs 🟩 <@<user:bob>>
				-# Take circles from one row. A button's number is how many it takes.
				-# Last move <t:…:R>
				- Take turns taking circles from one row, as many as you like.
				- A button's number is how many circles it takes.
				- Whoever takes the last circle wins."
			`);
			expect(labelRows(g.rows)).toMatchInlineSnapshot(`
				[
				  "·1 | ⋯(Give up)",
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
				-# 🟦 <@<user:alice>> vs 🟩 <@<user:bob>>
				- Take turns taking circles from one row, as many as you like.
				- A button's number is how many circles it takes.
				- Whoever takes the last circle wins."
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
				"<:error:0> It's <@<user:alice>>'s turn. Wait for them to move. If they haven't moved <t:…:R>, you can claim the win.",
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
				  "Go to their board | Place ship(off) | Ready(off)",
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
				buttonsOf(rows).find((b) => b.label === "Place ship")!.disabled,
			).toBe(false);
			await press("SHIPS");
			expect(labelRows(rows)).toMatchInlineSnapshot(`
				[
				  "‹ Back",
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
