// Sending a saved server panel from a panel command (a custom command the editor made:
// src/bot/features/custom-commands/run.ts).

import {
	fail,
	markup,
	noAnswer,
	raw,
	type Ctx,
	type Response,
} from "../../framework";
import { panelMessage } from "./stored-panel";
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
			markup`There is no saved panel named ${name} any more. A moderator can delete the command that sends it.`,
		);
	const shown = panelMessage(ctx, found.panel, "send");
	if ("error" in shown)
		return fail(raw("Error displaying a panel: " + shown.error));
	await ctx.discord.send(ctx.channelId, shown.message);
	return noAnswer;
}
