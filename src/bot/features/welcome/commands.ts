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

const SET_DOCS: { [which in Which]: CommandDocs } = {
	welcome: {
		path: "/help/messages/set-welcome",
		usage: "messages set welcome {Required|{Channel|channel}} {Required|message...}",
		description:
			"set a message to show when someone joins the server. use \\{Name\\} and \\{Mention\\} to include people's usernames/mentions",
		examples: [
			{
				in: "messages set goodbye {Channel|welcome}\nWelcome to the server \\{Mention\\} (\\{Name\\})!!! Make sure to check out the {Channel|rules}!",
				out: "{Atmention|you}, {Emoji|success} Welcome message set. Here is an example of what might be sent to {Channel|welcome} when someone joins:\n\nWelcome to the server {Atmention|person joining} (person joining)!!! Make sure to check out the {Channel|rules}!",
			},
		],
	},
	goodbye: {
		path: "/help/messages/set-goodbye",
		usage: "messages set goodbye {Required|{Channel|channel}} {Required|message...}",
		description:
			"set a message to show when someone leaves the server. use \\{Name\\} and \\{Mention\\} to include people's usernames/mentions",
		examples: [
			{
				in: "messages set goodbye {Channel|welcome}\nGoodbye \\{Name\\} (\\{Mention\\}), we will miss you!",
				out: "{Atmention|you}, {Emoji|success} Goodbye message set. Here is an example of what might be sent to {Channel|welcome} when someone leaves:\n\nGoodbye person leaving ({Atmention|person leaving}), we will miss you!",
			},
		],
	},
};

const ARG_DOCS = {
	welcome: {
		channel: "Channel to send join messages in",
		message:
			"Join message. Mention or Name in curly brackets is replaced by the joiner.",
	},
	goodbye: {
		channel: "Channel to send leave messages in",
		message:
			"Leave message. Mention or Name in curly brackets is replaced by the leaver.",
	},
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
			description: `disable the ${which} message`,
			examples: [],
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
