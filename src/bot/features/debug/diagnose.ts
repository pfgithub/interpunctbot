// /diagnose: the server's id and pointers to help with the features it has set up.

import { command, raw, reply } from "../../framework";
import { hasAutodeleteRules, ticketsConfigured } from "./storage";

export const diagnose = command({
	name: "diagnose",
	text: false,
	docs: {
		page: false,
		description:
			"Show this server's ID and where to get help with inter·punct's setup. The reply is visible to everyone in the channel. If the server has autodelete rules or tickets, it points to where to get help with them. Anyone can use it.",
	},
	errorStyle: "fancy", // `× Error:`, as its users know it
	args: {},
	requires: { guild: true },
	async run(ctx) {
		const guildId = ctx.guild!.id; // requires.guild
		const shard = ctx.guilds.shardOf(guildId);
		const modules = [
			"Diagnostics:\nServer ID: `" +
				guildId +
				"`" +
				(shard === undefined ? "" : ` (shard id ${shard})`),
		];
		if (await hasAutodeleteRules(guildId))
			modules.push(
				"Autodelete:\nDiagnostics for autodelete are not implemented yet. If you are having trouble with autodelete, you can ask for help on the support server",
			);
		if (await ticketsConfigured(guildId))
			modules.push("Tickets:\nUse `/ticket diagnose` for diagnostics");
		modules.push(
			"Support server:\nIf you need help with the bot, you can ask on the support server: <https://discord.gg/HVWCeXc>",
		);
		return reply(raw(modules.join("\n\n")));
	},
});
