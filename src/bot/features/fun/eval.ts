// eval: a joke. It never evaluates anything; it knows a few inputs and pretends.

import { stripMentions } from "../../../lib/text";
import {
	arg,
	command,
	emoji,
	escapeNoPings,
	fail,
	fixedText,
	mention,
	reply,
	userMarkdown,
	type Ctx,
	funOn,
} from "../../framework";
import { snowflakeTime } from "../../../lib/snowflake";

/**
 * The bot as a mention. Its id is known once its shard is ready, and messages only come
 * after that.
 */
function botName(ctx: Ctx) {
	const id = ctx.guilds.botUserId;
	if (id === undefined) throw new Error("the bot's own id isn't known yet");
	return mention({ user: id, ping: false });
}

/** `message.reply("…")`: the one input that "resolves" into a message. */
const REPLY_START = 'message.reply("';
const REPLY_END = '")';

export const evalCommand = command({
	name: "eval",
	slash: false,
	docs: {
		path: "/help/fun/eval",
		description: (t) => t.fun.eval.description,
		extendedDescription: (t) => t.fun.eval.extendedDescription,
		examples: (t) => t.fun.eval.examples,
	},
	args: {
		code: arg.words({ description: (t) => t.fun.eval.code }),
	},
	requires: { ...funOn, textOnly: true },
	run(ctx, { code: typed }) {
		const code = typed.replace(/(^`|`$)/g, "").trim();
		if (code === "1 + 1") return reply(fixedText("2"));
		if (code === "client.guilds.cache.size")
			return reply(ctx.t.framework.format.number(ctx.guilds.size));
		if (code === "client.token") return fail(ctx.t.fun.eval.no);
		if (code.startsWith(REPLY_START) && code.endsWith(REPLY_END))
			return reply(
				// the bot's own emoji, as markdown
				ctx.t.fun.eval.pending(userMarkdown(emoji("loading"))),
				{
					// "resolves": reply to the command, then show the "Message" it made
					async onSent(sent) {
						const content = stripMentions(
							code.slice(REPLY_START.length, -REPLY_END.length),
						);
						const answer = await ctx.discord.send(ctx.channelId, {
							// the member's own markdown, without its mentions
							text: userMarkdown(content),
							replyTo: ctx.textMessage?.id,
						});
						await ctx.discord.edit(sent.channelId, sent.messageId, {
							// as discord.js's Message printed
							text: ctx.t.fun.eval.message(
								botName(ctx),
								userMarkdown(
									escapeNoPings(content.substring(0, 50)),
								),
								new Date(snowflakeTime(answer.id)).toString(),
							),
						});
					},
				},
			);
		return fail(ctx.t.fun.eval.syntaxError);
	},
});
