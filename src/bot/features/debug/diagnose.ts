// /diagnose: the server's id and pointers to help with the features it has set up.

import { callOf, command, raw, reply } from "../../framework";
import { panelCommand as autodeleteCommand } from "../autodelete/panel";
import { ticketCommand } from "../tickets/panel";
import { hasAutodeleteRules, hasTicketSettings } from "./storage";

export const diagnose = command({
	name: "diagnose",
	text: false,
	docs: {
		path: "/help/diagnose",
		description:
			"Show this server's ID and where to get help with inter·punct's setup.",
		extendedDescription:
			"Anyone can use it, and everyone in the channel sees the reply. If the server has autodelete rules or tickets, the reply also says where to get help with them. Give the server ID when you ask for help on the support server. There is no text form.",
		examples: [
			{
				custom: "{ExampleUserMessageNoPfx|/diagnose}\n{ExampleBotMessage|Diagnostics:\nServer ID: `123456789012345678` (shard id 0)\n\nTickets:\n`/ticket` says whether tickets work and what's missing\n\nSupport server:\nIf you need help with the bot, you can ask on the support server: <https://interpunct.info/support>}",
			},
		],
	},
	args: {},
	requires: { guild: true },
	async run(ctx) {
		const guildId = ctx.guild.id; // requires.guild
		const shard = ctx.guilds.shardOf(guildId);
		const modules = [
			"Diagnostics:\nServer ID: `" +
				guildId +
				"`" +
				(shard === undefined ? "" : ` (shard id ${shard})`),
		];
		if (await hasAutodeleteRules(guildId))
			modules.push(
				`Autodelete:\n${(await callOf(ctx, autodeleteCommand)).markdown} shows each rule and says which ones can't delete, and why`,
			);
		if (await hasTicketSettings(guildId))
			modules.push(
				`Tickets:\n${(await callOf(ctx, ticketCommand)).markdown} says whether tickets work and what's missing`,
			);
		modules.push(
			"Support server:\nIf you need help with the bot, you can ask on the support server: <https://interpunct.info/support>",
		);
		return reply(raw(modules.join("\n\n")));
	},
});
