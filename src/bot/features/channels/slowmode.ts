// slowmode set: any slowmode, not only the values Discord's menu offers.

import { ChannelType } from "discord-api-types/v10";
import { durationFormat } from "../../../durationFormat";
import { arg, command, fail, raw, reply } from "../../framework";

const TEXT_CHANNEL: number = ChannelType.GuildText;

export const slowmodeSet = command({
	name: "slowmode set",
	docs: {
		path: "/help/channels/slowmode/set",
		usage: "slowmode set {Required|{Channel|channel}} {Required|{Duration|duration}}",
		description:
			"Set the slowmode for a channel to values that discord does not provide (such as 1 second, 45 minutes, ...). Maximum of 6 hours, minimum of 1 second, set to 0 to disable slowmode.",
		examples: [
			{
				in: "slowmode set {Channel|channel} 1 second",
				out: "{Atmention|you}, {Emoji|success} Slowmode for {Channel|channel} set to 1 second, 000ms",
			},
		],
	},
	args: {
		channel: arg.channel({ description: "Channel to set slowmode in" }),
		duration: arg.duration({
			description: "How long to set slowmode. Min: 1s, Max: 6h",
			autocomplete: false,
		}),
	},
	requires: { guild: true, runner: ["manage_channels"] },
	async run(ctx, { channel, duration }) {
		if (channel.type !== TEXT_CHANNEL)
			return fail("Slowmode can only be set on text channels.");
		const seconds = Math.ceil(duration / 1000);
		await ctx.discord.setSlowmode(
			channel.id,
			seconds,
			`set by <@${ctx.user.id}>`,
		);
		return reply(
			raw(
				`Slowmode for <#${channel.id}> set to ${durationFormat(seconds * 1000)}.`,
			),
			{ tone: "success" },
		);
	},
});
