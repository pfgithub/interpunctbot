// Sending a saved server panel, for panel commands (custom commands the panel editor
// makes). `sendPanel(ctx, name)` is the interface the custom commands feature uses; it
// runs today's panel editor code until the panels port (G3) replaces it.

import { Routes } from "discord-api-types/v10";
import client from "../../../../bot";
import {
	fail,
	none,
	raw,
	type Ctx,
	type Response,
} from "../../../bot/framework";
import { displayPanel, encodePanel, getPanelByInfo } from "./paneleditor";

/**
 * Posts the server's panel `name` in the channel (not as a reply), if whoever ran the
 * command may give every role on it, and the bot may too.
 */
export async function sendPanel(ctx: Ctx, name: string): Promise<Response> {
	if (!ctx.guild) throw new Error("sendPanel: not in a guild");
	const panel = await getPanelByInfo(ctx.guild.id, name);
	if (!panel)
		return fail(
			raw(
				"Error displaying panel, it no longer exists. Named: [" +
					name +
					"]. tell a server mod to do command /delete or something.",
			),
		);
	const guild = await client.guilds.fetch(ctx.guild.id);
	const member = await guild.members.fetch(ctx.user.id);
	const shown = displayPanel(
		encodePanel(panel.saved_state),
		{ guild, message: { member } },
		"error",
	);
	if (shown.result === "error")
		return fail(raw("Error displaying a panel: " + shown.error));
	await client.rest.post(Routes.channelMessages(ctx.channelId), {
		body: shown.message,
	});
	return none;
}
