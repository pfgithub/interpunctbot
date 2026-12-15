// /autopublish add: a rule, stored with the autodelete rules, that publishes every new
// message in an announcement channel to the servers that follow it. It shows, and is
// deleted, in the autodelete panel.

import { ChannelType } from "discord-api-types/v10";
import { arg, callOf, command, fail, raw, reply } from "../../framework";
import { panelCommand } from "./panel";
import { addRule, ruleLimitText } from "./storage";

export const autopublishAdd = command({
	name: "autopublish add",
	text: false,
	docs: {
		usage: "autopublish add {Required|channel}",
		description:
			"Publish every new message in an announcement channel automatically. {Interpunct} publishes each new message in the channel to the servers that follow it; messages someone already published are skipped. The rule shows in the {Command|autodelete} panel; stop it there with **Edit**.",
		extendedDescription: `{Heading|Who can use it}
Manage Server and Manage Messages. {Interpunct} needs Manage Messages in that channel.`,
		examples: [
			{
				custom: "{ExampleUserMessageNoPfx|/autopublish add channel:#news}\n{ExampleBotMessage|These types of messages will be automatically published.\n> To remove it, use /autodelete}",
			},
		],
	},
	args: {
		channel: arg.channel({
			description: "The announcement channel to publish messages from",
			types: [ChannelType.GuildAnnouncement],
		}),
	},
	requires: {
		guild: true,
		runner: ["manage_server", "manage_messages"],
		bot: { in: "channel", perms: ["manage_messages"] },
	},
	async run(ctx, { channel }) {
		const added = await addRule(ctx.guild.id, {
			type: "publish",
			channel: channel.id,
			disabled: false,
		});
		if ("limit" in added) return fail(raw(ruleLimitText(added.limit)));
		return reply(
			raw(
				"These types of messages will be automatically published.\n" +
					`> To remove it, use ${(await callOf(ctx, panelCommand)).markdown}`,
			),
		);
	},
});
