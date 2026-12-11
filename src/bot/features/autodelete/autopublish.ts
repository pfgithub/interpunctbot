// /autopublish add: a rule, stored with the autodelete rules, that publishes every new
// message in an announcement channel to the servers that follow it. It is listed and
// removed with autodelete's commands.

import { ChannelType } from "discord-api-types/v10";
import { arg, command, fail, raw, reply } from "../../framework";
import { addRule } from "./storage";

const add = command({
	name: "autopublish add",
	text: false,
	docs: {
		usage: "autopublish add {Required|channel}",
		description:
			"Publish every new message in an announcement channel automatically. {Interpunct} publishes each new message in the channel to the servers that follow it; messages someone already published are skipped. The rule shows in {Command|autodelete list}; stop it with {Command|autodelete remove}.",
		extendedDescription: `{Heading|Who can use it}
Manage Server (or the bot manager role) and Manage Messages. {Interpunct} needs Manage Messages in that channel.`,
		examples: [
			{
				custom: "{ExampleUserMessageNoPfx|/autopublish add channel:#news}\n{ExampleBotMessage|These types of messages will be automatically published.\n> To remove this rule, `ip!autodelete remove 1`}",
			},
		],
	},
	errorStyle: "cross", // `× Error:`, as its users know it
	args: {
		channel: arg.channel({
			description: "The announcement channel to publish messages from",
			types: [ChannelType.GuildAnnouncement],
		}),
	},
	requires: {
		guild: true,
		runner: ["manage_bot", "manage_messages"],
		bot: { in: "channel", perms: ["manage_messages"] },
	},
	async run(ctx, { channel }) {
		const guildId = ctx.guild!.id; // requires.guild
		const added = await addRule(guildId, {
			type: "channel",
			channel: channel.id,
			duration: { type: "autopublish" },
		});
		if ("limit" in added)
			return fail(
				raw(
					`This server has reached its autodelete limit (${added.limit}).\n` +
						"> To increase this limit, ask on the support server\n" +
						`> Make sure to include your server id which is \`${guildId}\`\n` +
						"> https://interpunct.info/support",
				),
			);
		return reply(
			raw(
				"These types of messages will be automatically published.\n" +
					`> To remove this rule, \`ip!autodelete remove ${added.id}\``,
			),
		);
	},
});

export const autopublishCommands = [add];
