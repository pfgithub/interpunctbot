// Every settings page's "‹ All settings": the settings home in place of the pressed message.
// The home lists every area, and the areas' pages link back to it, so the home module is
// loaded when this is called, not when a page's module is (no import cycle).

import type { GuildCtx, Response } from "../../framework";

/** The first page in place of the pressed message. */
export async function openSettings(ctx: GuildCtx): Promise<Response> {
	const { openSettingsHome } = await import("./home");
	return await openSettingsHome(ctx);
}
