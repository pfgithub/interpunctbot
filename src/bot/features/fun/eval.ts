// eval: a joke. It never evaluates anything; it knows a few inputs and pretends.

import { stripMentions } from "../../../lib/text";
import {
	arg,
	command,
	escapeNoPings,
	fail,
	raw,
	reply,
	type Ctx,
} from "../../framework";
import { snowflakeTime } from "../../../lib/snowflake";
import { emoji } from "../../framework";
import { fun } from "./requires";

/** The bot as a mention, or its name before it knows its own id. */
const botName = (ctx: Ctx) =>
	ctx.guilds.botUserId === undefined
		? "inter·punct"
		: `<@${ctx.guilds.botUserId}>`;

/** `message.reply("…")`: the one input that "resolves" into a message. */
const REPLY_START = 'message.reply("';
const REPLY_END = '")';

export const evalCommand = command({
	name: "eval",
	slash: false,
	docs: {
		path: "/help/fun/eval",
		description: "Pretend to run JavaScript; it only knows a few inputs.",
		extendedDescription:
			"It doesn't run code. It answers 1 + 1, client.guilds.cache.size and a few others, and gives a syntax error for anything else.",
		examples: [{ in: "eval 1 + 1", out: "2" }],
	},
	args: {
		code: arg.words({ description: "The JavaScript to pretend to run" }),
	},
	requires: { ...fun, textOnly: true },
	run(ctx, { code: typed }) {
		const code = typed.replace(/(^`|`$)/g, "").trim();
		if (code === "1 + 1") return reply(raw("2"));
		if (code === "client.guilds.cache.size")
			return reply(raw(ctx.guilds.size.toLocaleString("en-US")));
		if (code === "client.token") return fail("no");
		if (code.startsWith(REPLY_START) && code.endsWith(REPLY_END))
			return reply(
				raw(emoji("loading") + ' Promise { <state>: "pending" }'),
				{
					// "resolves": reply to the command, then show the "Message" it made
					async onSent(sent) {
						const content = stripMentions(
							code.slice(REPLY_START.length, -REPLY_END.length),
						);
						const answer = await ctx.discord.send(ctx.channelId, {
							text: raw(content),
							replyTo: ctx.textMessage?.id,
						});
						await ctx.discord.edit(sent.channelId, sent.messageId, {
							text: raw(
								`Message { author: ${botName(ctx)}, content: "` +
									escapeNoPings(content.substring(0, 50)) +
									'", createdAt: ' +
									new Date(
										snowflakeTime(answer.id),
									).toString() +
									// as many as discord.js's Message had
									", ...30 more }",
							),
						});
					},
				},
			);
		return fail(
			raw("```diff\n- SyntaxError: expected expression, got ')'\n```"),
		);
	},
});
