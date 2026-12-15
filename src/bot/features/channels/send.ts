// send: one message to several channels, the channels mentioned anywhere in the command.

import { ChannelType } from "discord-api-types/v10";
import { humanList, stripMentions } from "../../../lib/text";
import {
	arg,
	beforeCommand,
	callOf,
	code,
	command,
	fail,
	loadCommandPrefix,
	raw,
	reply,
	type Command,
	type Ctx,
} from "../../framework";
import type { ChannelId } from "../../../lib/snowflake";

// a channel's type as a number: what the guild state holds
const TEXT_CHANNEL: number = ChannelType.GuildText;

const MORE_INFO =
	"<https://interpunct.info/sending-messages-to-multiple-channels>";
const permissionsHelp = (bot: string) =>
	`Maybe ${bot} does not have permission to Read and Send Messages there?
Check the channel settings to see if ${bot} has permission to read and send messages.
> Discord Support: <https://support.discord.com/hc/en-us/articles/206029707-Setting-Up-Permissions-FAQ>
> Command Help: ${MORE_INFO}`;

/** The channels of this server mentioned in `text`, in order, each once. */
function mentionedChannels(ctx: Ctx, text: string) {
	// the pattern has one group
	const ids = new Set(
		[...text.matchAll(/<#(\d+)>/g)].map((m) => m[1]! as ChannelId),
	);
	return [...ids].flatMap((id) => {
		const c = ctx.guilds.channel(id);
		return c && c.guildId === ctx.guild?.id ? [c] : [];
	});
}

/** the command's name before it was renamed, which still works and says so */
const OLD_NAME = "channels sendmany";

export const send: Command = command({
	name: "send",
	docs: {
		args: { message: { label: ["channels", "message"] } },
		path: "/help/channels/send",
		description:
			"Send the same message to several channels at once. Mention every channel to send to; the mentions can go anywhere in the command.",
		extendedDescription:
			'All mentions (channels, members, roles, @everyone and @here) are removed from the message that\'s sent. Only text channels work. The old name {Command|channels sendMany} still works.\n\n{Heading|Common problems}\n- "It could not be sent to #channel. Maybe inter·punct does not have permission to Read and Send Messages there?" → Give {Interpunct} View Channel and Send Messages there.\n- "No channels were tagged!" → Mention each channel to send to, like {Channel|rules}.',
		examples: [
			{
				in: "send {Channel|other} {Channel|third} hello @everyone",
				out: "{Atmention|you}, {Emoji|success} Your message was sent to {Channel|other} and {Channel|third}.",
			},
		],
	},
	args: {
		message: arg.words({
			description:
				"The channels to send to, as mentions, and the text to send",
		}),
	},
	requires: { textOnly: true, runner: ["manage_channels"] },
	text: { aliases: [OLD_NAME] },
	slash: false,
	async run(ctx, { message }) {
		const channels = mentionedChannels(ctx, message);
		if (channels.length === 0)
			return fail(
				raw(`**No channels were tagged!**
To send a message to multiple channels, tag every channel you want to send the message to, like this:
${(await callOf(ctx, send, { message: "This is my great message! #rules #general" })).markdown}
> More Info: ${MORE_INFO}`),
			);

		// the message without @everyone, @here or any other mention
		const safeMessage = raw(stripMentions(message));
		const sent: string[] = [];
		const failed: string[] = [];
		const notText: string[] = [];
		for (const c of channels) {
			const at = `<#${c.id}>`;
			if (c.type !== TEXT_CHANNEL) {
				notText.push(at);
				continue;
			}
			try {
				await ctx.discord.send(c.id, { text: safeMessage });
				sent.push(at);
			} catch {
				// most likely no permission to see or write in the channel: listed below
				failed.push(at);
			}
		}

		const bot = `<@${ctx.guilds.botUserId ?? ""}>`;
		if (failed.length === 0 && notText.length === 0) {
			if (ctx.textMessage?.typedName === OLD_NAME)
				return reply(
					raw(
						`Message sent. ${code(beforeCommand(await loadCommandPrefix(ctx)) + "channels sendMany").markdown} has been renamed, next time you can use ${(await callOf(ctx, send, { message: "#channels …message" })).markdown}`,
					),
					{ tone: "warning" },
				);
			return reply(
				raw(`Your message was sent to ${humanList(sent, "and")}.`),
				{
					tone: "success",
				},
			);
		}
		const lines = sent.length
			? [`Your message was sent to ${humanList(sent, "and")}.`]
			: [];
		if (notText.length)
			lines.push(
				`${lines.length ? "It" : "Your message"} wasn't sent to ${humanList(notText, "or")}: only text channels work.`,
			);
		if (failed.length)
			lines.push(
				`${lines.length ? "It" : "Your message"} could not be sent to ${humanList(failed, "or")}. ${permissionsHelp(bot)}`,
			);
		return fail(raw(lines.join("\n")));
	},
});
