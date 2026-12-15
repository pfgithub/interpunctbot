// The stored button games: rows of the framework's `elements` table (kind, stage, state).
import { expect, vi } from "vitest";
import { parseCustomId } from "../../src/bot/framework/elements";
import { stripPosition } from "../../src/bot/framework/message";
import { dbJson, type BotProcess } from "./bot";

type Rows = { components: { custom_id?: string }[] }[];

/**
 * The stored game the buttons of a bot response belong to, once the bot has saved the state
 * they show (`{ kind, stage, state }`). The response alone doesn't mean the row is written;
 * the buttons' custom ids (`#n#E|<kind>|<id>|<stage>|<name>`) carry the stage the row has.
 */
export async function savedGame(bot: BotProcess, rows: Rows): Promise<any> {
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
