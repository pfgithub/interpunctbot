// The `games` table behind the button games (src/commands/fun/buttongames/tictactoe.ts).
import { expect, vi } from "vitest";
import { dbJson, type BotProcess } from "./bot";

type Rows = { components: { custom_id?: string }[] }[];

/**
 * The stored game the buttons of a bot response belong to, once the bot has saved the state
 * they show. The bot sends the redrawn message before it writes the row (updateGameState),
 * so the response alone doesn't mean the row is written; the buttons' custom ids
 * (`GAME|<id>|<kind>|<stage>|<name>`) carry the stage the row will have.
 */
export async function savedGame(bot: BotProcess, rows: Rows): Promise<any> {
	const key = rows
		.flatMap((r) => r.components)
		.map((c) => /GAME\|(\w+)\|\w+\|(\d+)\|/.exec(c.custom_id ?? ""))
		.find((m) => m);
	if (!key) throw new Error("no game buttons in the response");
	const id = parseInt(key[1], 36);
	const stage = Number(key[2]);
	return await vi.waitFor(
		async () => {
			const [row] = await bot.query<{ data: string }>(
				"select data from games where id = ?",
				[id],
			);
			const data = dbJson(row.data);
			expect(data.stage).toBe(stage);
			return data;
		},
		{ timeout: 5000 },
	);
}
