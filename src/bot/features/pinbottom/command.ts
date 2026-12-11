// `ip!pinbottom <channel> [message]` and /msgs pinbottom: set the message kept at the
// bottom of a channel; no message stops it.

import { stripMentions } from "../../../lib/text";
import {
	arg,
	command,
	fail,
	hasMentionEveryone,
	raw,
	reply,
	setterMentions,
	withWarnings,
	type Ctx,
} from "../../framework";
import { cannotSendIn } from "../welcome/channel";
import { forgetLastPost, repost } from "./repost";
import { updatePinbottom } from "./storage";

/** requires.guild */
const guildOf = (ctx: Ctx) => ctx.guild!;

export const pinbottom = command({
	name: "pinbottom",
	slash: { name: "msgs pinbottom" },
	docs: {
		path: "/help/channels/pinbottom",
		usage: "pinbottom {Required|{Channel|channel}} {Required|message...}",
		description:
			"{Interpunct} will send a message and make sure it always stays near the bottom of the channel",
		extendedDescription:
			"Use {Command|pinbottom {Channel|channel}} to unpin.",
		examples: [],
	},
	args: {
		channel: arg.channel({ description: "Channel to pin the message in" }),
		message: arg.optional(arg.words({ description: "Message to pin" })),
	},
	requires: { guild: true, runner: ["manage_bot"] },
	async run(ctx, args) {
		let message = args.message ?? "";
		const channel = args.channel;
		const warnings: string[] = [];
		if (!hasMentionEveryone(ctx)) {
			const stripped = stripMentions(message);
			if (stripped !== message)
				warnings.push(
					"To include mentions in the pinned message, you must have permission to MENTION_EVERYONE.",
				);
			message = stripped;
		}
		message = message.trim();
		const answer = async () => {
			const refused = cannotSendIn(ctx, channel);
			if (refused) return refused;
			// try sending once before committing to the pinbottom
			try {
				await repost({ ...ctx, guild: guildOf(ctx) }, channel.id);
			} catch {
				return fail(
					raw(
						`I don't have permission to send messages in <#${channel.id}> :(`,
					),
				);
			}
			await updatePinbottom(guildOf(ctx).id, channel.id, (p) => {
				p.pinBottom = message;
				p.pinBottomMentions = setterMentions(ctx, message);
				p.lastestPinBottom = undefined;
			});
			forgetLastPost(channel.id);
			return reply(raw("Success!"), { tone: "success" });
		};
		return withWarnings(
			warnings.map((w) => raw(w)),
			await answer(),
		);
	},
});
