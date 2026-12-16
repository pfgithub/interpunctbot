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
	message,
	moved,
	reply,
	userMarkdown,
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
		args: {
			message: { label: (t) => t.channels.send.labels, optional: true },
		},
		path: "/help/channels/send",
		description: (t) => t.channels.send.description,
		extendedDescription: (t) => t.channels.send.extendedDescription,
		examples: (t) => t.channels.send.examples,
	},
	args: {
		message: arg.textOnly(
			arg.words({
				description: (t) => t.channels.send.args.message,
			}),
		),
	},
	requires: sending,
	async run(ctx, { message: typed }) {
		if (ctx.surface !== "text") return writer(ctx);
		const channels = typed ? mentionedChannels(ctx, typed) : [];
		if (!channels.length)
			return reply(
				message(ctx.t.channels.send.pressWrite, [
					[
						button({
							label: ctx.t.channels.send.write,
							style: "primary",
							customId: sendRoute.id(),
						}),
					],
				]),
			);
		// the message without the channels, @everyone, @here or any other mention
		return await sendTo(
			ctx,
			channels,
			{ text: userMarkdown(stripMentions(typed ?? "")) },
			"public",
		);
	},
});

const USE_SEND: MovedTo = async (ctx) =>
	ctx.t.channels.send.moved(await callOf(ctx, send));

/** `sendmsg` and `channels sendMany`, which /send does now. */
export const sendMoved: Command[] = ["sendmsg", "channels sendMany"].map(
	(name) => moved(name, USE_SEND),
);
