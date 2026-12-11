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
		page: false,
		description:
			"Automatically publish messages in an announcements channel",
	},
	errorStyle: "fancy", // libfancy's `× Error:`
	args: {
		channel: arg.channel({
			description: "Channel to delete messages in",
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
					`This server has reached its autoact limit (${added.limit}).\n` +
						"> To increase this limit, ask on the support server\n" +
						`> Make sure to include your server id which is \`${guildId}\`\n` +
						"> https://discord.gg/fYFZCaG25k",
				),
			);
		return reply(
			raw(
				"These types of messages will be automatically published .\n" +
					`> To remove this rule, \`ip!autodelete remove ${added.id}\``,
			),
		);
	},
});

export const autopublishCommands = [add];
