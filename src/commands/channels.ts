import * as Discord from "discord.js";
import { TextChannel } from "discord.js";
import { ilt, perr } from "../lib/errors";
import { messages } from "../../messages";
import { durationFormat } from "../durationFormat";
import * as nr from "../NewRouter";

// nr.globalCommand(
// 	"/help/channels/purge/until",
// 	"purge until",
// 	{
// 		usage: "purge until {Required|message url}",
// 		description:
// 			"Delete messages backwards until reaching a specific message. (also deletes that message).",
// 		examples: [
// 			{
// 				in:
// 					"purge https://discordapp.com/channels/407693624374067201/407917609636462592/407918623353602049",
// 				out:
// 					"{Atmention|you}, {Emoji|success} Succesfully deleted 3 messages.",
// 			},
// 		],
// 	},
// 	nr.passthroughArgs,
// 	async ([messageLink], info) => {
// 		// fetch message from the link
// 		// confirm("are you sure")
// 	},
// );
nr.globalCommand(
	"/help/channels/purge",
	"purge",
	{
		usage: "purge {Required|message count}",
		description: "Purge messages in a channel. Skips pinned messages.",
		examples: [
			{
				in: "purge 1",
				out: "{Atmention|you}, {Emoji|success} Succesfully deleted 1 message.",
			},
		],
		perms: { runner: ["manage_messages_thischannel"] }, // would be neat if adding "guild" here would pass in an info with guild and db guarenteed
	},
	nr.list(nr.a.number()),
	async ([messageLimit], info) => {
		if (!info.guild || !info.db) {
			return await info.error(
				messages.failure.command_cannot_be_used_in_pms(info),
			);
		}

		if (
			messageLimit < 1 ||
			messageLimit > 100 ||
			!Number.isInteger(messageLimit)
		) {
			return await info.error(
				messages.channels.purge.message_limit(info, messageLimit),
			);
		}

		const channel = info.message.channel as TextChannel;
		const messagesToDeleteOrig = await channel.messages.fetch({
			limit: messageLimit,
		});
		const messagesToDelete = messagesToDeleteOrig.filter(
			(msg) => !msg.pinned,
		);
		const skip_count = messagesToDeleteOrig.size - messagesToDelete.size;
		// const confirmationResult = await info.confirm("are you sure?");
		// if (!confirmationResult) {
		// 	return;
		// }
		// if(!await info.confirm("are you sure?")){ return; }
		// this can be done with an emoji reaction system like goirankbot has
		// this can be done with our await confirm() thing that uses buttons
		const progressMessage = await info.channel.send(
			messages.channels.purge.in_progress(info, messagesToDelete.size),
		);
		const now = new Date().getTime();
		const toBulkDelete = messagesToDelete.filter(
			(m) => m.createdAt.getTime() > now - 13 * 24 * 60 * 60 * 1000, // 13 just in case. discord limit is 14
		);
		const toSlowDelete = messagesToDelete.filter(
			(m) => m.createdAt.getTime() <= now - 13 * 24 * 60 * 60 * 1000,
		);
		await channel.bulkDelete(toBulkDelete);
		let deletedCount = toBulkDelete.size;
		const stres = async () => {
			const progressPerdeci = Math.floor(
				(deletedCount / messagesToDelete.size) * 10,
			);
			const iltres = await ilt<Discord.Message<boolean>>(
				progressMessage.edit(
					`Deleting messages... [\`${
						"X".repeat(progressPerdeci) +
						" ".repeat(10 - progressPerdeci)
					}\`] (${deletedCount} / ${messagesToDelete.size})`,
				),
				"purge messages progress bar",
			);
			if (iltres.error) return; // nope stop
			updateProgressInterval = startUpdateThing();
		};
		const startUpdateThing = () =>
			setTimeout(
				() => perr(stres(), "updating message delete progress message"),
				3000,
			);
		let updateProgressInterval = startUpdateThing();
		for (const [, message] of toSlowDelete) {
			await message.delete();
			deletedCount++;
		}
		clearInterval(updateProgressInterval);
		await info.success(
			messages.channels.purge.success(
				info,
				messagesToDelete.size,
				skip_count,
			),
		);
		await progressMessage.delete();
	},
);

/*
@CommandDocumentation /help/channels/slowmode

## Slow Mode

## {Emoji|admins} Enable Slowmode

: {Command|channel slowmode set {Required|seconds} {Enum|seconds|minutes|hours|days} {Required|{Channel|channel}}}
: {Command|channel slowmode disable {Required|{Channel|channel}}
: Set slowmode on {Channel|channel} to some number of seconds.
Command: channel slowmode set 2 seconds #general
Output: @you, {Emoji|success} Slowmode for {Channel|channel} set to 2 seconds.

*/

nr.globalCommand(
	"/help/channels/slowmode/set",
	"slowmode set",
	{
		usage: "slowmode set {Required|{Channel|channel}} {Required|{Duration|duration}}",
		description:
			"Set the slowmode for a channel to values that discord does not provide (such as 1 second, 45 minutes, ...). Maximum of 6 hours, minimum of 1 second, set to 0 to disable slowmode.",
		examples: [
			{
				in: "slowmode set {Channel|channel} 1 second",
				out: "{Atmention|you}, {Emoji|success} Slowmode for {Channel|channel} set to 1 second, 000ms",
			},
		],
		perms: { runner: ["manage_channels"] },
	},
	nr.list(nr.a.channel(), nr.a.duration()),
	async ([channel, time], info) => {
		const guild = info.guild;
		if (!guild) {
			return await info.error(
				messages.failure.command_cannot_be_used_in_pms(info),
			);
		}

		if (channel.type !== Discord.ChannelType.GuildText) {
			return await info.error(
				"Slowmode can only be set on text channels.",
			);
		}
		const finalTime = Math.ceil(time / 1000);
		const finalTimeMS = finalTime * 1000;
		await (channel as Discord.GuildTextBasedChannel).setRateLimitPerUser(
			finalTime,
			"set by " + info.message.author.toString(),
		);
		return await info.success(
			`Slowmode for ${channel.toString()} set to ${durationFormat(
				finalTimeMS,
			)}.`,
		);
	},
);
