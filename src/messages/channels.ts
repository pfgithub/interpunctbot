import Info from "../Info";
import * as Discord from "discord.js";
import { orlist, andlist, plural } from "../../messages";

export const channelsMessages = {
	purge: {
		message_limit: (info: Info, messageLimit: number): string =>
			!messageLimit
				? `A message limit must be given, such as \`${info.prefix}purge 25\``
				: messageLimit < 1
					? `Message limit must be positive.`
					: messageLimit > 100
						? `Message limit must be between 1 and 100`
						: `Message limit must be an integer.`,
		in_progress: (info: Info, messagesToDelete: number): string =>
			`Deleting ${messagesToDelete} messages...`,
		success: (
			info: Info,
			messagesToDelete: number,
			skip_count: number,
		): string =>
			`Succesfully deleted ${messagesToDelete} messages.` +
			// eslint-disable-next-line eqeqeq -- skip_count is a number, so != and !== agree
			(skip_count != 0
				? " (Skipped " + skip_count + " pinned messages)"
				: ""),
	},
	spacing: {
		no_channels_to_space: (info: Info): string =>
			`**There are no channels to put spaces in!**
To add spaces to a channel, put dashes (\`-\`) where you want the spaces to go or replace a custom character using
\`\`\`
${info.prefix}space channels \`_\`
\`\`\`
> More Info: <https://interpunct.info/spacing-channels>`,
		succeeded_spacing: (info: Info, channels: Discord.Channel[]): string =>
			`The channel${plural(channels)} ${andlist(
				channels.map((c) => c.toString()),
			)} now have spaces.`,
		autospace_info_off: (info: Info): string =>
			`> If you want channels to automatically have spaces in the future, use \`${info.prefix}space channels automatically\``,
		autospace_info_on: (info: Info): string =>
			`Channels should be given spaces automatically because you have \`ip!space channels enable\`d.`,
		partially_succeeded_spacing: (
			info: Info,
			channels: Discord.Channel[],
			failedChannels: Discord.Channel[],
		): string =>
			`The channel${plural(channels)} ${andlist(
				channels.map((c) => c.toString()),
			)} now have spaces.
The channel${plural(failedChannels)} ${andlist(
				failedChannels.map((c) => c.toString()),
			)} could not be given spaces. Maybe ${
				info.atme
			} does not have permission to Manage Channels?
If you wanted spaces in these channels, check the channel settings to see if ${
				info.atme
			} has permission to manage them.

> Discord Support: <https://support.discordapp.com/hc/en-us/articles/206029707-How-do-I-set-up-Permissions->
> Command Help: <https://interpunct.info/spacing-channels>`,
		failed_spacing: (
			info: Info,
			failedChannels: Discord.Channel[],
		): string =>
			`The channel${plural(failedChannels)} ${andlist(
				failedChannels.map((c) => c.toString()),
			)} could not be given spaces. Maybe ${
				info.atme
			} does not have permission to Manage Channels?
If you wanted spaces in these channels, check the channel settings to see if ${
				info.atme
			} has permission to manage them.
> Discord Support: <https://support.discordapp.com/hc/en-us/articles/206029707-How-do-I-set-up-Permissions->
> Command Help: <https://interpunct.info/spacing-channels>`,
	},
	send_many: {
		no_channels_tagged: (info: Info): string =>
			`**No channels were tagged!**
To send a message to multiple channels, tag every channel you want to send the message to, like this:
\`\`\`
${info.prefix}send This is my great message! #rules #general
\`\`\`
> More Info: <https://interpunct.info/sending-messages-to-multiple-channels>`,
		succeeded_sending: (info: Info, channels: Discord.Channel[]): string =>
			`Your message was sent to ${andlist(
				channels.map((c) => c.toString()),
			)}.`,
		partially_succeeded_sending: (
			info: Info,
			channels: Discord.Channel[],
			failedChannels: Discord.Channel[],
		): string =>
			`Your message was sent to ${andlist(
				channels.map((c) => c.toString()),
			)}.
It could not be sent to ${orlist(
				failedChannels.map((c) => c.toString()),
			)}. Maybe ${
				info.atme
			} does not have permission to Read and Send Messages there?
Check the channel settings to see if ${
				info.atme
			} has permission to read and send messages.
> Discord Support: <https://support.discordapp.com/hc/en-us/articles/206029707-How-do-I-set-up-Permissions->
> Command Help: <https://interpunct.info/sending-messages-to-multiple-channels>`,
		failed_sending: (
			info: Info,
			failedChannels: Discord.Channel[],
		): string =>
			`Your message could not be sent to ${orlist(
				failedChannels.map((c) => c.toString()),
			)}. Maybe ${
				info.atme
			} does not have permission to Read and Send Messages there?
Check the channel settings to see if ${
				info.atme
			} has permission to read and send messages.
> Discord Support: <https://support.discordapp.com/hc/en-us/articles/206029707-How-do-I-set-up-Permissions->
> Command Help: <https://interpunct.info/sending-messages-to-multiple-channels>`,
	},
};
