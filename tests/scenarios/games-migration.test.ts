// Games posted before the button games moved to the framework's `elements` table: their
// `games` rows were copied over by a migration under the
// same id, as `elements` rows with the game's kind, stage and state, and their old buttons
// (`GAME|<id>|<kind>|<stage>|<name>`) keep working after the move and a restart. The
// states are what the old code stored.

import { describe, expect, it } from "vitest";
import { openDb, useBot } from "../harness/bot";
import { textOf } from "../harness/layout";

const gameId = (n: number) => n.toString(36).padStart(7, "0");

describe("games posted before the move to elements", () => {
	const t = useBot();

	it("keep working: every kind's old buttons, the stage check, after a restart", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.createUser("alice");
		const bob = t.discord.createUser("bob");
		guild.addMember(alice);
		guild.addMember(bob);
		t.discord.deliverGuild(guild);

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
		const joining = { mode: "joining", initiator: alice.id };
		// [id, kind, stage, state, an old button's name, who presses it]
		const games: [number, string, number, unknown, string, typeof alice][] =
			[
				[
					101,
					"TTT",
					0,
					{ mode: "joining", first_player: alice.id },
					"join",
					bob,
				],
				[102, "CG", 0, joining, "join", bob],
				[103, "C4", 2, joining, "join", bob],
				[104, "CHK", 0, joining, "join", bob],
				[105, "UTTT", 0, joining, "join", bob],
				[106, "PS2", 0, joining, "join", bob],
				[107, "CALC", 5, { current: "12" }, "I,3", alice],
				[
					108,
					"ITTT",
					0,
					{ kind: "joining", initiator: alice.id },
					"JOIN",
					bob,
				],
				[
					109,
					"BTTL",
					1,
					{
						your_board: board(),
						their_board: board(),
						initiator: alice.id,
						crosshair: {},
						who: "your_board",
						ships: [false, true, true, true, true, true],
					},
					"NUM,x,0",
					alice,
				],
				[
					110,
					"GOI",
					3,
					{
						player: alice.id,
						level: "tree",
						start_time: 0,
						event_index: 1,
						events: [],
					},
					"GO_up",
					bob,
				],
			];

		await t.bot.restart(async () => {
			const knex = openDb(t.bot);
			try {
				// as the copy made them
				await knex("elements").insert(
					games.map(([id, kind, stage, state]) => ({
						id,
						kind,
						stage,
						state: JSON.stringify(state ?? null),
						last_used: Date.now(),
					})),
				);
			} finally {
				await knex.destroy();
			}
		});

		const shown: Record<string, string> = {};
		for (const [id, kind, stage, , name, who] of games) {
			// the game's message as the bot posted it before the move, as its player sees it
			const button = `#0#GAME|${gameId(id)}|${kind}|${stage}|${name}`;
			const msg = t.discord.olderRender(
				t.discord.botMessageWith(general, [button]),
			);
			const r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, who, button),
			);
			shown[kind] =
				r.type + " " + t.discord.redact(textOf(r.data)).split("\n")[0];
			if (r.type !== 7) continue;
			// the same button again: the game has moved on, so it only redraws the
			// game as stored, with the element's own custom_ids at the new stage
			const stale = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, who, button),
			);
			expect(stale.type).toBe(7);
			expect(textOf(stale.data)).toBe(textOf(r.data));
			expect(JSON.stringify(stale.data.components)).toBe(
				JSON.stringify(r.data.components),
			);
		}
		expect(shown).toMatchInlineSnapshot(`
			{
			  "BTTL": "7 .",
			  "C4": "7 ### Connect 4",
			  "CALC": "7 \`\`\`",
			  "CG": "7 ### Circle Game",
			  "CHK": "7 ### Checkers",
			  "GOI": "4 <:error:0> Only <@<user:alice>> can play this game. To start your own, use </play:<id>>.",
			  "ITTT": "7 ### Infinite Tic Tac Toe",
			  "PS2": "7 ### Paper Soccer",
			  "TTT": "7 ### Tic Tac Toe",
			  "UTTT": "7 ### Ultimate Tic Tac Toe",
			}
		`);
	});
	it("an old tic tac toe that ended without saying how, or was canceled without saying by whom, redraws as such", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.createUser("alice");
		const bob = t.discord.createUser("bob");
		guild.addMember(alice);
		guild.addMember(bob);
		t.discord.deliverGuild(guild);

		const X = "X" as const;
		const O = "O" as const;
		// [id, stage, state, a button of its message from before]: the old code's states
		const games: [number, number, unknown, string][] = [
			[
				201,
				6,
				{
					mode: "won",
					board: {
						grid: [
							[X, X, X],
							[O, O, " "],
							[" ", " ", " "],
						],
					},
					player: X,
					players: { X: alice.id, O: bob.id },
				},
				// alice's last move
				"T,2,0",
			],
			[202, 1, { mode: "canceled", initiator: alice.id }, "join"],
		];
		await t.bot.restart(async () => {
			const knex = openDb(t.bot);
			try {
				await knex("elements").insert(
					games.map(([id, stage, state]) => ({
						id,
						kind: "TTT",
						stage,
						state: JSON.stringify(state),
						last_used: Date.now(),
					})),
				);
			} finally {
				await knex.destroy();
			}
		});

		const shown: string[] = [];
		for (const [id, stage, , name] of games) {
			// the game has moved on since the button was drawn: the press redraws it
			const button = `#0#GAME|${gameId(id)}|TTT|${stage - 1}|${name}`;
			const msg = t.discord.olderRender(
				t.discord.botMessageWith(general, [button]),
			);
			const r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, bob, button),
			);
			expect(r.type).toBe(7);
			shown.push(t.discord.redact(textOf(r.data)));
		}
		expect(shown).toMatchInlineSnapshot(`
			[
			  "### Tic Tac Toe
			This game is over.
			-# <:ttt_x:0> <@<user:alice>> vs <:ttt_o:0> <@<user:bob>>
			- Take turns putting your mark on an empty square.
			- Three of your marks in a row (across, down or diagonally) win.
			- A full board with no three in a row is a tie.",
			  "### Tic Tac Toe
			Canceled.",
			]
		`);
	});
});
