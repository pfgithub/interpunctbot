import * as Discord from "discord.js";
import { ilt } from "../lib/errors";
import { messages } from "../../messages";
import * as nr from "../NewRouter";
import { stripMentions } from "../lib/text";

nr.globalCommand(
	"/help/channels/send",
	"send",
	{
		usage: "send {Required|{Channel|list-of-channels}} {Required|message to send}",
		description: "Send a message to multiple channels at once",
		examples: [
			{
				in: "send {Channel|channel-one} {Channel|channel-two} hi!",
				out: "{Atmention|you}, {Emoji|success} Your message was sent to {Channel|channel-one}, {Channel|channel-two}",
			},
		],
		perms: { runner: ["manage_channels"], raw_message: true },
	},
	nr.passthroughArgs,
	async ([cmd], info) => {
		// mentions of channels in other servers don't count
		const channelsToSendTo = [
			...info.raw_message!.mentions.channels.values(),
		].filter((c) => "guildId" in c && c.guildId === info.guild?.id);

		if (channelsToSendTo.length === 0) {
			return await info.error(
				messages.channels.send_many.no_channels_tagged(info),
			);
		}

		const safeMessage = stripMentions(cmd); // makes a message safe (removes @everyone and @here and all other mentions)

		const failures: Discord.Channel[] = [];
		const successes: Discord.Channel[] = []; // maybe do Message[] and link to every message i.p sent?
		for (const channel of channelsToSendTo) {
			if (channel.type !== Discord.ChannelType.GuildText) {
				failures.push(channel);
				continue;
			}
			const sent = await ilt(
				channel.send(safeMessage),
				"sending message for sendmany",
			);
			if (sent.error) {
				failures.push(channel);
			} else {
				successes.push(channel);
			}
		}

		if (failures.length === 0) {
			if (info.message.content.includes("channels sendMany")) {
				return await info.warn(
					info.tag`Message sent. {Command|channels sendMany} has been renamed, next time you can use {Command|send #channels …message}`,
				);
			}
			return await info.success(
				messages.channels.send_many.succeeded_sending(info, successes),
			);
		}
		if (successes.length === 0) {
			return await info.error(
				messages.channels.send_many.failed_sending(info, failures),
			);
		}
		return await info.error(
			messages.channels.send_many.partially_succeeded_sending(
				info,
				successes,
				failures,
			),
		);
	},
);
