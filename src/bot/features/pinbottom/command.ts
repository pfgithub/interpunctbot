// `ip!pinbottom <channel> [message]` and /msgs pinbottom: set the message kept at the
// bottom of a channel; no message stops it.

import { stripMentions } from "../../../lib/text";
import {
	arg,
	command,
	hasMentionEveryone,
	raw,
	reply,
	setterMentions,
	withWarnings,
	type Ctx,
} from "../../framework";
import { cannotSendIn } from "../welcome/channel";
import { forgetLastPost } from "./repost";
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
		const refused = cannotSendIn(ctx, channel);
		if (refused)
			return withWarnings(
				warnings.map((w) => raw(w)),
				refused,
			);
		// the copy posted last stays known, so the next copy replaces it
		await updatePinbottom(guildOf(ctx).id, channel.id, (p) => {
			p.pinBottom = message;
			p.pinBottomMentions = setterMentions(ctx, message);
		});
		forgetLastPost(channel.id);
		return withWarnings(
			warnings.map((w) => raw(w)),
			reply(raw("Success!"), { tone: "success" }),
		);
	},
});
