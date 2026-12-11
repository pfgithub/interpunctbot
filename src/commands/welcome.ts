import { mentionsSetterCanSend } from "../mentions";
import * as Discord from "discord.js";
import Info from "../Info";
import * as nr from "../NewRouter";
import { stripMentions } from "../lib/text";

async function cannotSendIn(
	channel: Discord.GuildChannel,
	info: Info,
): Promise<boolean> {
	if (channel.type !== Discord.ChannelType.GuildText) {
		await info.error(
			"Cannot send messages in a " +
				channel.type +
				" channel. Please select a text channel.",
		);
		return true;
	}
	if (
		!channel.permissionsFor(channel.guild.members.me!)?.has("SendMessages")
	) {
		await info.error(
			"I do not have permissions to send messages in " +
				channel.toString() +
				".",
		);
		return true;
	}
	return false;
}

nr.globalCommand(
	"/help/messages/set-goodbye",
	"messages set goodbye",
	{
		usage: "messages set goodbye {Required|{Channel|channel}} {Required|message...}",
		description:
			"set a message to show when someone leaves the server. use \\{Name\\} and \\{Mention\\} to include people's usernames/mentions",
		examples: [
			{
				in: "messages set goodbye {Channel|welcome}\nGoodbye \\{Name\\} (\\{Mention\\}), we will miss you!",
				out: "{Atmention|you}, {Emoji|success} Goodbye message set. Here is an example of what might be sent to {Channel|welcome} when someone leaves:\n\nGoodbye person leaving ({Atmention|person leaving}), we will miss you!",
			},
		],
		perms: { runner: ["manage_bot"] },
	},
	nr.list(nr.a.channel(), ...nr.a.words()),
	async ([channel, message], info) => {
		if (!info.db) {
			return await info.docs("/errors/pms", "error");
		}
		const theyCanMention =
			info.message.member!.permissions.has("MentionEveryone");

		if (await cannotSendIn(channel, info)) return;

		if (!theyCanMention) {
			const nmsg = stripMentions(message);
			if (nmsg !== message)
				await info.warn(
					"To include arbitrary mentions in the goodbye message, you must have permission to MENTION_EVERYONE.",
				);
			message = nmsg;
		}
		message = message.trim();
		if (!message.includes("{Mention}") && !message.includes("{Name}")) {
			await info.warn(
				"To include the username or mention the user who left, put `{Mention}` or `{Name}` in your message.",
			);
		}

		const events = await info.db.getEvents();
		events.userLeave = {
			action: "message",
			message: message,
			channel: channel.id,
			mentions: mentionsSetterCanSend(message, info.message.member!),
		};
		await info.db.setEvents(events);

		await info.success(
			"Goodbye message set. Here is an example of what might be sent to <#" +
				channel.id +
				"> when someone leaves:\n\n" +
				message
					.split("{Name}")
					.join("inter·punct")
					.split("{Mention}")
					.join(info.atme),
		);
	},
);

nr.globalCommand(
	"/help/messages/remove-welcome",
	"messages remove welcome",
	{
		usage: "messages remove welcome",
		description: "disable the welcome message",
		examples: [],
		perms: { runner: ["manage_bot"] },
	},
	nr.list(),
	async ([], info) => {
		if (!info.db) {
			return await info.docs("/errors/pms", "error");
		}

		const events = await info.db.getEvents();
		events.userJoin = {
			action: "none",
		};
		await info.db.setEvents(events);

		await info.success("Welcome message removed.");
	},
);

nr.globalCommand(
	"/help/messages/remove-goodbye",
	"messages remove goodbye",
	{
		usage: "messages remove goodbye",
		description: "disable the goodbye message",
		examples: [],
		perms: { runner: ["manage_bot"] },
	},
	nr.list(),
	async ([], info) => {
		if (!info.db) {
			return await info.docs("/errors/pms", "error");
		}

		const events = await info.db.getEvents();
		events.userLeave = {
			action: "none",
		};
		await info.db.setEvents(events);

		await info.success("Goodbye message removed.");
	},
);

nr.globalCommand(
	"/help/messages/set-welcome",
	"messages set welcome",
	{
		usage: "messages set welcome {Required|{Channel|channel}} {Required|message...}",
		description:
			"set a message to show when someone joins the server. use \\{Name\\} and \\{Mention\\} to include people's usernames/mentions",
		examples: [
			{
				in: "messages set goodbye {Channel|welcome}\nWelcome to the server \\{Mention\\} (\\{Name\\})!!! Make sure to check out the {Channel|rules}!",
				out: "{Atmention|you}, {Emoji|success} Welcome message set. Here is an example of what might be sent to {Channel|welcome} when someone joins:\n\nWelcome to the server {Atmention|person joining} (person joining)!!! Make sure to check out the {Channel|rules}!",
			},
		],
		perms: { runner: ["manage_bot"] },
	},
	nr.list(nr.a.channel(), ...nr.a.words()),
	async ([channel, message], info) => {
		if (!info.db) {
			return await info.docs("/errors/pms", "error");
		}
		const theyCanMention =
			info.message.member!.permissions.has("MentionEveryone");

		if (await cannotSendIn(channel, info)) return;

		if (!theyCanMention) {
			const nmsg = stripMentions(message);
			if (nmsg !== message)
				await info.warn(
					"To include arbitrary mentions in the welcome message, you must have permission to MENTION_EVERYONE.",
				);
			message = nmsg;
		}
		message = message.trim();
		if (!message.includes("{Mention}") && !message.includes("{Name}")) {
			await info.warn(
				"To include the username or mention the user who joined, put `{Mention}` or `{Name}` in your message.",
			);
		}

		const events = await info.db.getEvents();
		events.userJoin = {
			action: "message",
			message: message,
			channel: channel.id,
			mentions: mentionsSetterCanSend(message, info.message.member!),
		};
		await info.db.setEvents(events);

		await info.success(
			"Welcome message set. Here is an example of what might be sent to <#" +
				channel.id +
				"> when someone joins:\n\n" +
				message
					.split("{Name}")
					.join("inter·punct")
					.split("{Mention}")
					.join(info.atme),
		);
	},
);

export { cannotSendIn };
