// The "‹ All settings" button of each area's panel: the /settings hub (./home.ts), in the
// same message. The hub imports every area's panel to show it, so the panels reach the hub
// through this, loaded when the button is pressed, and the modules have no import cycle.

import type { GuildCtx, Response } from "../../framework";

export async function backToSettings(ctx: GuildCtx): Promise<Response> {
	const { openSettings } = await import("./home");
	return await openSettings(ctx);
}
