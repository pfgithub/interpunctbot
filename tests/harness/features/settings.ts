// Helpers for the /settings tests (settings.test.ts, settings-slash.test.ts): play panel
// steps as a flow, read a settings column.

import { expect } from "vitest";
import { parseFlow, type Step, type World } from "../../../sim/flow/format";
import { runFlow, type FlowSession } from "../../../sim/flow/runner";
import type { BotProcess } from "../../../sim/start-bot";
import type { FakeDiscord } from "../../../sim/fake-discord";
import { SETTINGS_AREAS } from "../../../src/bot/features/settings/home";

/** General's → on /settings' first page: each area has one, in SETTINGS_AREAS' order. */
const GENERAL_BUTTON = SETTINGS_AREAS.findIndex((a) => a.id === "general") + 1;

/** /settings, then General's →. */
export const OPEN_GENERAL: Step[] = [
	{ as: "owner", in: "general", slash: "settings" },
	{ click: GENERAL_BUTTON, on: { contains: "inter·punct settings" } },
];

/** A server built from `world` with `steps` played in it; every step must succeed. */
export async function playSettings(
	discord: FakeDiscord,
	world: World,
	steps: Step[],
): Promise<FlowSession> {
	const flow = parseFlow({ name: "test", world, steps }, "test");
	const run = await runFlow(discord, flow);
	expect(
		run.failed && `${run.failed.text}: ${run.failed.error}`,
	).toBeUndefined();
	return run.session;
}

/** A column of the guild's settings row, as stored. */
export async function settingsColumn(
	bot: BotProcess,
	guildId: string,
	name: string,
): Promise<unknown> {
	const rows = await bot.query<Record<string, unknown>>(
		`select "${name}" as v from guilds where id = ?`,
		[guildId],
	);
	return rows[0]?.v;
}
