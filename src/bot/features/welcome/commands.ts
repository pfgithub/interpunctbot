// `ip!messages set|remove welcome|goodbye` and /msgs user_join|user_leave: the message
// posted when someone joins or leaves the server.

import { stripMentions } from "../../../lib/text";
import {
	arg,
	command,
	fail,
	raw,
	reply,
	setterMentions,
	hasMentionEveryone,
	withWarnings,
	type Command,
	type CommandDocs,
	type Ctx,
} from "../../framework";
import { cannotSendIn } from "./channel";
import { setMemberMessage, type Which } from "./storage";

/** requires.guild */
const guildId = (ctx: Ctx) => ctx.guild!.id;

const WORDS = {
	welcome: {
		Name: "Welcome",
		slash: "user_join",
		who: "joined",
		when: "joins",
	},
	goodbye: {
		Name: "Goodbye",
		slash: "user_leave",
		who: "left",
		when: "leaves",
	},
} as const;

const COMMON_PROBLEMS = (which: Which) =>
	`{Heading|Common problems}\n- "I do not have permissions to send messages in #channel." → Give {Interpunct} Send Messages in that channel.\n- "Cannot send messages in a … channel. Please select a text channel." → Pick a text channel.\n- "The message is empty…" → Write a message after the channel. To stop posting one, use {Command|messages remove ${which}}.\n- "To include arbitrary mentions in the ${which} message, you must have permission to MENTION_EVERYONE." → Your mentions were removed. Ask someone with Mention Everyone to set the message.`;

const SET_DOCS: { [which in Which]: CommandDocs } = {
	welcome: {
		path: "/help/messages/set-welcome",
		usage: "messages set welcome {Required|channel} {Required|message}",
		description:
			"Post a message in a channel when someone joins the server.",
		extendedDescription:
			"{Code|\\{Mention\\}} becomes a mention of the new member (it pings only them) and {Code|\\{Name\\}} their name: their server nickname, else display name, else username. Setting it again replaces the message. The channel must be a text channel {Interpunct} can send messages in. If you don't have Mention Everyone, other mentions (@everyone, @here, users, roles and channels) are removed from the message. The text form can be several lines; the slash form is one line. The text form also works as {Command|settings events welcome}.\n\n" +
			COMMON_PROBLEMS("welcome"),
		examples: [
			{
				in: "messages set welcome {Channel|welcome} Welcome \\{Mention\\} (\\{Name\\})!",
				out: "{Atmention|you}, {Emoji|success} Welcome message set. Here is an example of what might be sent to {Channel|welcome} when someone joins:\n\nWelcome {Atmention|inter·punct} (inter·punct)!",
			},
		],
	},
	goodbye: {
		path: "/help/messages/set-goodbye",
		usage: "messages set goodbye {Required|channel} {Required|message}",
		description:
			"Post a message in a channel when someone leaves the server.",
		extendedDescription:
			"It's also posted when someone is kicked or banned. {Code|\\{Mention\\}} becomes a mention of the member (they've left, so it doesn't notify them) and {Code|\\{Name\\}} their display name, else username (not their server nickname). Setting it again replaces the message. The rules for the channel and mentions are the same as for {Command|messages set welcome}. The text form also works as {Command|settings events goodbye}.\n\n" +
			COMMON_PROBLEMS("goodbye"),
		examples: [
			{
				in: "messages set goodbye {Channel|welcome} Bye \\{Name\\} (\\{Mention\\})",
				out: "{Atmention|you}, {Emoji|success} Goodbye message set. Here is an example of what might be sent to {Channel|welcome} when someone leaves:\n\nBye inter·punct ({Atmention|inter·punct})",
			},
		],
	},
};

const ARG_DOCS = {
	welcome: {
		channel: "The text channel to post the welcome message in",
		message:
			"The message; Mention or Name in curly brackets becomes the new member's mention or name",
	},
	goodbye: {
		channel: "The text channel to post the goodbye message in",
		message:
			"The message; Mention or Name in curly brackets becomes the leaving member's mention or name",
	},
};

const REMOVE_DOCS: { [which in Which]: string } = {
	welcome: "Stop posting a message when someone joins.",
	goodbye: "Stop posting a message when someone leaves.",
};

function set(which: Which): Command {
	const w = WORDS[which];
	return command({
		name: `messages set ${which}`,
		slash: { name: `msgs ${w.slash} set` },
		text: { aliases: [`settings events ${which}`] },
		docs: SET_DOCS[which],
		args: {
			channel: arg.channel({ description: ARG_DOCS[which].channel }),
			message: arg.words({ description: ARG_DOCS[which].message }),
		},
		requires: { guild: true, runner: ["manage_bot"] },
		async run(ctx, { channel, message }) {
			const refused = cannotSendIn(ctx, channel);
			if (refused) return refused;
			const warnings: string[] = [];
			if (!hasMentionEveryone(ctx)) {
				const stripped = stripMentions(message);
				if (stripped !== message)
					warnings.push(
						`To include arbitrary mentions in the ${which} message, you must have permission to MENTION_EVERYONE.`,
					);
				message = stripped;
			}
			message = message.trim();
			if (!message)
				return withWarnings(
					warnings.map((t) => raw(t)),
					fail(
						raw(
							`The message is empty. To stop posting one, use \`${
								ctx.surface === "text"
									? (await ctx.guild!.settings.getPrefix()) +
										`messages remove ${which}`
									: `/msgs ${w.slash} off`
							}\`.`,
						),
					),
				);
			if (!message.includes("{Mention}") && !message.includes("{Name}"))
				warnings.push(
					`To include the username or mention the user who ${w.who}, put \`{Mention}\` or \`{Name}\` in your message.`,
				);
			await setMemberMessage(guildId(ctx), which, {
				action: "message",
				message,
				channel: channel.id,
				mentions: setterMentions(ctx, message),
			});
			const preview = message
				.split("{Name}")
				.join("inter·punct")
				.split("{Mention}")
				.join(`<@${ctx.guilds.botUserId ?? ""}>`);
			return withWarnings(
				warnings.map((t) => raw(t)),
				reply(
					raw(
						`${w.Name} message set. Here is an example of what might be sent to <#${channel.id}> when someone ${w.when}:\n\n${preview}`,
					),
					{ tone: "success" },
				),
			);
		},
	});
}

function remove(which: Which): Command {
	const w = WORDS[which];
	return command({
		name: `messages remove ${which}`,
		slash: { name: `msgs ${w.slash} off` },
		docs: {
			path: `/help/messages/remove-${which}`,
			usage: `messages remove ${which}`,
			description: REMOVE_DOCS[which],
			examples: [
				{
					in: `messages remove ${which}`,
					out: `{Atmention|you}, {Emoji|success} ${w.Name} message removed.`,
				},
			],
		},
		args: {},
		requires: { guild: true, runner: ["manage_bot"] },
		async run(ctx) {
			await setMemberMessage(guildId(ctx), which, { action: "none" });
			return reply(raw(`${w.Name} message removed.`), {
				tone: "success",
			});
		},
	});
}

export const commands: Command[] = [
	set("welcome"),
	remove("welcome"),
	set("goodbye"),
	remove("goodbye"),
];
