// send: one message to several channels, the channels mentioned anywhere in the command.

import { ChannelType } from "discord-api-types/v10";
import { humanList, stripMentions } from "../../../lib/text";
import {
	arg,
	callOf,
	command,
	fail,
	raw,
	reply,
	type Command,
	type Ctx,
} from "../../framework";
import { beforeCommand, code } from "../../framework/naming";

const TEXT_CHANNEL: number = ChannelType.GuildText;

const MORE_INFO =
	"<https://interpunct.info/sending-messages-to-multiple-channels>";
const PERMISSIONS_HELP = (bot: string) =>
	`Maybe ${bot} does not have permission to Read and Send Messages there?
Check the channel settings to see if ${bot} has permission to read and send messages.
> Discord Support: <https://support.discordapp.com/hc/en-us/articles/206029707-How-do-I-set-up-Permissions->
> Command Help: ${MORE_INFO}`;

/** The channels of this server mentioned in `text`, in order, each once. */
function mentionedChannels(ctx: Ctx, text: string) {
	// the pattern has one group
	const ids = new Set([...text.matchAll(/<#(\d+)>/g)].map((m) => m[1]!));
	return [...ids].flatMap((id) => {
		const c = ctx.guilds.channel(id);
		return c && c.guildId === ctx.guild?.id ? [c] : [];
	});
}

const prefixOf = async (ctx: Ctx) =>
	ctx.guild ? await ctx.guild.settings.loadPrefix() : "";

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
				out: "{Atmention|you}, {Emoji|success} Your message was sent to {Channel|other} and {Channel|third}. (They get the message hello, without the mention.)",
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
	text: { aliases: ["channels sendmany"] },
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
		for (const c of channels) {
			const at = `<#${c.id}>`;
			if (c.type !== TEXT_CHANNEL) {
				failed.push(at);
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
		if (failed.length === 0) {
			if (ctx.textMessage?.content.includes("channels sendMany"))
				return reply(
					raw(
						`Message sent. ${code(beforeCommand(await prefixOf(ctx)) + "channels sendMany").markdown} has been renamed, next time you can use ${(await callOf(ctx, send, { message: "#channels …message" })).markdown}`,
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
		if (sent.length === 0)
			return fail(
				raw(
					`Your message could not be sent to ${humanList(failed, "or")}. ${PERMISSIONS_HELP(bot)}`,
				),
			);
		return fail(
			raw(
				`Your message was sent to ${humanList(sent, "and")}.
It could not be sent to ${humanList(failed, "or")}. ${PERMISSIONS_HELP(bot)}`,
			),
		);
	},
});
