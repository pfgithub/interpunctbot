// Sending a saved server panel from a panel command (a custom command the editor made:
// src/bot/features/custom-commands/run.ts).

import { fail, none, raw, type Ctx, type Response } from "../../framework";
import { panelMessage } from "./panel";
import { loadPanel } from "./storage";

/**
 * Posts the server's panel `name` in the channel (not as a reply), if whoever ran the
 * command may give every role on it, and the bot may too. In servers only.
 */
export async function sendPanel(ctx: Ctx, name: string): Promise<Response> {
	if (!ctx.guild) throw new Error("sendPanel: not in a guild");
	const found = await loadPanel(ctx.guild.id, name);
	if (!found)
		return fail(
			raw(
				"Error displaying panel, it no longer exists. Named: [" +
					name +
					"]. tell a server mod to do command /delete or something.",
			),
		);
	const shown = panelMessage(ctx, found.panel, "send");
	if ("error" in shown)
		return fail(raw("Error displaying a panel: " + shown.error));
	await ctx.discord.send(ctx.channelId, shown.message);
	return none;
}
