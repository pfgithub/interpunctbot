// The stored button games: rows of the framework's `elements` table (kind, stage, state).
import { expect, vi } from "vitest";
import { dbJson, type BotProcess } from "./bot";

type Rows = { components: { custom_id?: string }[] }[];

/**
 * The stored game the buttons of a bot response belong to, once the bot has saved the state
 * they show (`{ kind, stage, state }`). The response alone doesn't mean the row is written;
 * the buttons' custom ids (`GAME|<id>|<kind>|<stage>|<name>` or
 * `E|<kind>|<id>|<stage>|<name>`) carry the stage the row has.
 */
export async function savedGame(bot: BotProcess, rows: Rows): Promise<any> {
	const key = rows
		.flatMap((r) => r.components)
		.map((c) => {
			const id = c.custom_id ?? "";
			const old = /GAME\|(\w+)\|\w+\|(\d+)\|/.exec(id);
			if (old) return { id: old[1]!, stage: old[2]! };
			const el = /#E\|\w+\|(\w+)\|(\d+)\|/.exec(id);
			return el && { id: el[1]!, stage: el[2]! };
		})
		.find((m) => m);
	if (!key) throw new Error("no game buttons in the response");
	const id = parseInt(key.id, 36);
	const stage = Number(key.stage);
	return await vi.waitFor(
		async () => {
			const [row] = await bot.query<{
				kind: string;
				stage: number | string;
				state: string;
			}>("select kind, stage, state from elements where id = ?", [id]);
			if (!row) throw new Error(`no elements row for game ${key.id}`);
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
