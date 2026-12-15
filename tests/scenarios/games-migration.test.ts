// Games posted before the button games moved to the framework's `elements` table: their
// `games` rows are copied over by migrations/20261211160100_games_to_elements.js (run
// before the bot starts, as a deploy's ExecStartPre does), and their old buttons
// (`GAME|<id>|<kind>|<stage>|<name>`) keep working after the move and a restart. The
// states are what the old code stored.

import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb, useBot } from "../harness/bot";
import { textOf } from "../harness/layout";

const require_ = createRequire(import.meta.url);
const migration = (name: string) =>
	require_(path.resolve(__dirname, "../../migrations", name)) as {
		up(knex: unknown): Promise<void>;
	};
// The `games` table as it stood before the move (the cleanup migration has since dropped it).
const gamesTable = [
	"20210526132631_games.js",
	"20261211100000_games_last_used.js",
].map(migration);
const copyGames = migration("20261211160100_games_to_elements.js");

const gameId = (n: number) => n.toString(36).padStart(7, "0");

describe("games posted before the move to elements", () => {
	const t = useBot();

	it("keep working: every kind's old buttons, the stage check, after a restart", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.makeUser("alice");
		const bob = t.discord.makeUser("bob");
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
				for (const m of gamesTable) await m.up(knex);
				await knex("games").insert(
					games.map(([id, kind, stage, state]) => ({
						id,
						data: JSON.stringify({ kind, stage, state }),
						last_used: Date.now(),
					})),
				);
				await copyGames.up(knex);
				await knex.schema.dropTable("games");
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
			  "C4": "7 ",
			  "CALC": "7 \`\`\`",
			  "CG": "7 It's your turn <@<user:alice>>",
			  "CHK": "7 **Checkers**",
			  "GOI": "4 <:error:0> This isn't your game - make your own.",
			  "ITTT": "7 <@<user:alice>>'s turn (X)",
			  "PS2": "7 -",
			  "TTT": "7 It's your turn <@<user:alice>>, You are X",
			  "UTTT": "7 ",
			}
		`);
	});
});
