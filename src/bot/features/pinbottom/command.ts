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
		usage: "pinbottom {Required|channel} {Optional|message}",
		description:
			"Keep a message at the bottom of a channel by reposting it after new messages.",
		extendedDescription:
			'After someone sends a message in the channel, {Interpunct} posts your message again and deletes its previous copy, at most once every 5 seconds. The first copy appears after the next message in the channel. Each channel can have one; setting another replaces it. To stop, use the command with the channel and no message. If you don\'t have Mention Everyone, mentions are removed from the message. Who can use it: Manage Server or the bot manager role.\n\n{Heading|Common problems}\n- "I do not have permissions to send messages in #channel." → give {Interpunct} Send Messages in that channel.\n- "To include mentions in the pinned message, you must have permission to MENTION_EVERYONE." → your mentions were removed. Ask someone with Mention Everyone to set the message.',
		examples: [
			{
				in: "pinbottom {Channel|other} Read the rules!",
				out: "{Atmention|you}, {Emoji|success} Success!",
			},
		],
	},
	args: {
		channel: arg.channel({
			description: "The channel to keep the message in",
		}),
		message: arg.optional(
			arg.words({
				description:
					"The message to keep at the bottom (leave empty to stop)",
			}),
		),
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
