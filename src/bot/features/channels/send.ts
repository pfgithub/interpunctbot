// /send: one message, posted by the bot in one channel or several. The slash command opens
// the Send form (msgtools/write.ts); the text form takes the channels as mentions anywhere
// in it, or, with none, answers with a Write button that opens the form.

import { stripMentions } from "../../../lib/text";
import type { ChannelId } from "../../../lib/snowflake";
import {
	arg,
	button,
	callOf,
	command,
	markup,
	message,
	moved,
	raw,
	reply,
	type Command,
	type Ctx,
	type MovedTo,
} from "../../framework";
import { sendRoute, sendTo, sending, writer } from "../msgtools/write";

/** The channels of this server mentioned in `text`, in order, each once. */
function mentionedChannels(ctx: Ctx, text: string): ChannelId[] {
	// the pattern has one group
	const ids = new Set(
		[...text.matchAll(/<#(\d+)>/g)].map((m) => m[1]! as ChannelId),
	);
	return [...ids].filter(
		(id) => ctx.guilds.channel(id)?.guildId === ctx.guild?.id,
	);
}

export const send: Command = command({
	name: "send",
	docs: {
		args: { message: { label: ["channels", "message"], optional: true } },
		path: "/help/channels/send",
		description:
			"Write a message and have inter·punct post it in this channel or several others.",
		extendedDescription:
			'The form has a menu of channels, with this one chosen, and the message: text, or a design code from the website. The message never pings anyone. You need Manage Messages, and in each channel Send Messages and Manage Messages.\n\nThe text form takes the channels as mentions anywhere in it, and posts the rest without mentions; without channels, it answers with a Write button that opens the form.\n\n{Heading|Common problems}\n- "You need Manage Messages in #channel to have me post there" → Get Manage Messages in that channel, or choose another.\n- "I couldn\'t post in #channel" → Give {Interpunct} View Channel and Send Messages there.',
		examples: [
			"send {Channel|rules} {Channel|general} Welcome to the server!",
		],
	},
	args: {
		message: arg.textOnly(
			arg.words({
				description:
					"The channels to post in, as mentions, and the text to post",
			}),
		),
	},
	requires: sending,
	async run(ctx, { message: typed }) {
		if (ctx.surface !== "text") return writer(ctx);
		const channels = typed ? mentionedChannels(ctx, typed) : [];
		if (!channels.length)
			return reply(
				message(
					raw(
						"Press **Write** to write the message and choose the channels; I'll post it there.",
					),
					[
						[
							button({
								label: "Write",
								style: "primary",
								customId: sendRoute.id(),
							}),
						],
					],
				),
			);
		// the message without the channels, @everyone, @here or any other mention
		return await sendTo(
			ctx,
			channels,
			{ text: raw(stripMentions(typed ?? "")) },
			"public",
		);
	},
});

const USE_SEND: MovedTo = async (ctx) =>
	markup`Use ${await callOf(ctx, send)}: it opens a form for the message and the channels.`;

/** `sendmsg` and `channels sendMany`, which /send does now. */
export const sendMoved: Command[] = ["sendmsg", "channels sendMany"].map(
	(name) => moved(name, USE_SEND),
);
