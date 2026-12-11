import { pausedNote } from "../autodeletePause";
import { assertNever } from "../lib/errors";
import { messages, safe } from "../../messages";
import { AutodeleteRule, AutodeleteRuleNoID } from "../Database";
import { durationFormat } from "../durationFormat";
import * as nr from "../NewRouter";
import { a, AP } from "./argumentparser";

nr.addDocsWebPage(
	"/help/autodelete",
	"Autodelete",
	"have inter·punct remove certain messages automatically",
	`{Title|Autodelete}
Autodelete in inter·punct can be set up to delete messages automatically from a user, in a channel, or starting with a given prefix, after a time period.

{Heading|Using autodelete rules to create a 3s-delete channel}
{ExampleUserMessage|autodelete add 3s channel {Channel|3s-delete}}
Any messages sent in {Channel|3s-delete} will be deleted after 3 seconds.

{Heading|Using autodelete rules to delete bot messages after a certain time period}
{ExampleUserMessage|autodelete add 10 seconds user {Atmention|Mee6}}
Any messages sent by {Atmention|Mee6} will be deleted after 10 seconds.

{Heading|Using autodelete rules to ban reaction gifs from tenor}
{ExampleUserMessage|autodelete add 1 second prefix https://tenor.com/}
{ExampleUserMessageNoPfx|https://tenor.com/ this message will be deleted}
Note: Autodelete rules set to <1 second will PM the user of the deleted message.

{Heading|When inter·punct can't delete}
Autodelete needs inter·punct to have the Manage Messages permission in the channel. If it loses it there and keeps failing for a few minutes, the rule pauses in that channel and {Command|autodelete list} shows it as paused. Give inter·punct Manage Messages again and the rule resumes by itself with the next matching message.

{Heading|Commands}
{CmdSummary|autodelete add}
{CmdSummary|autodelete list}
{CmdSummary|autodelete remove}`,
);

export function printrule(rule: AutodeleteRule): string {
	if (typeof rule.duration !== "number") {
		if (rule.duration.type === "autopublish" && rule.type === "channel") {
			return "Automatically publish messages in #" + rule.channel;
		} else return "Other rule";
	}
	if (rule.type === "prefix") {
		return `Remove messages starting with ${
			rule.prefix
		} after ${durationFormat(rule.duration)}`;
	}
	if (rule.type === "channel") {
		return `Remove messages in <#${
			rule.channel
		}> after ${durationFormat(rule.duration)}`;
	}
	if (rule.type === "user") {
		return `Remove messages from user <@${rule.user}> after ${durationFormat(rule.duration)}`;
	}
	if (rule.type === "role") {
		return `Remove messages from user <@&${rule.role}> after ${durationFormat(rule.duration)}`;
	}
	if (rule.type === "counting") {
		return `Remove messages in <#${
			rule.channel
		}> that do not count after ${durationFormat(rule.duration)}`;
	}
	if (rule.type === "textonly") {
		return `Remove text-only messages in <#${rule.channel}>`;
	}
	return assertNever(rule);
}

const autodelete_perms = {
	runner: ["manage_channels", "manage_bot"],
	bot: ["manage_messages"],
} as const;

nr.globalCommand(
	"/help/autodelete/list",
	"autodelete list",
	{
		usage: "autodelete list",
		description: "list all autodelete rules on this server",
		examples: [],
		perms: { runner: autodelete_perms.runner },
	},
	nr.passthroughArgs,
	async ([cmd], info) => {
		if (!info.db) {
			return await info.error(
				messages.failure.command_cannot_be_used_in_pms(info),
			);
		}
		const ap = await AP({
			info,
			cmd,
			partial: true,
			help: "/help/autodelete/list",
		});
		if (!ap) return;
		const autodelete = await info.db.getAutodelete();
		return await info.result(
			"Autodelete Rules:\n" +
				autodelete.rules
					.map(
						(
							rule, // {Command|"+escape("autodelete remove "+rule.id)+"}
						) =>
							"`" +
							safe(info.prefix) +
							"autodelete remove " +
							rule.id +
							"` - " +
							printrule(rule) +
							pausedNote(rule),
					)
					.join("\n"),
		);
	},
);
nr.globalCommand(
	"/help/autodelete/remove",
	"autodelete remove",
	{
		usage: "autodelete remove #",
		description:
			"remove an autodelete rule. use {Command|autodelete list} to list.",
		examples: [],
		perms: { runner: autodelete_perms.runner },
	},
	nr.passthroughArgs,
	async ([cmd], info) => {
		if (!info.db) {
			return await info.error(
				messages.failure.command_cannot_be_used_in_pms(info),
			);
		}
		const ap = await AP(
			{ info, cmd, partial: true, help: "/help/autodelete/remove" },
			a.number(),
		);
		if (!ap) return;
		const [id] = ap.result;
		const res = await info.db.removeAutodelete(id);
		if (!res)
			return await info.error(
				"Autodelete rule not found? " +
					info.tag`{Command|autodelete list}`,
			);
		return await info.success("Autodelete rule removed");
	},
);

nr.addHelpDocsPage("/help/autodelete/add/prefix", {
	title: "autodelete prefix",
	usage: "autodelete add {Required|{Duration}} prefix {Required|the prefix}",
	description:
		"create an autodelete rule to remove all messages that start with a specified prefix",
	examples: [
		{
			in: "autodelete add 1s prefix https://tenor.com/",
			out: "{Atmention|you}, {Emoji|success} These types of messages will be automatically deleted after 1 second.\nNIY\nExample of a message that will be removed: {Code|https://tenor.com/}",
		},
	],
	perms: autodelete_perms,
});

// nr.addDocsShorthand("autodelete add prefix", "/help/autodelete/add/prefix");

nr.addHelpDocsPage("/help/autodelete/add/channel", {
	title: "autodelete channel",
	usage: "autodelete add {Required|{Duration}} channel {Required|{Channel|the-channel}}",
	description:
		"create an autodelete rule to remove all messages in a certain channel",
	examples: [],
	perms: autodelete_perms,
});

nr.addHelpDocsPage("/help/autodelete/add/user", {
	title: "autodelete user",
	usage: "autodelete add {Required|{Duration}} user {Required|{Atmention|the-user}}",
	description:
		"create an autodelete rule to remove all messages from a certain user or bot",
	examples: [],
	perms: autodelete_perms,
});

nr.addHelpDocsPage("/help/autodelete/add/role", {
	title: "autodelete role",
	usage: "autodelete add {Required|{Duration}} role {Required|{Role|the role}}",
	description:
		"create an autodelete rule to remove all messages from people with a certain role",
	examples: [],
	perms: autodelete_perms,
});

nr.addHelpDocsPage("/help/autodelete/add/counting", {
	title: "autodelete counting",
	usage: "autodelete add {Required|{Duration}} counting {Required|{Channel|the channel}}",
	description:
		"create an autodelete rule to remove all messages from people not counting sequentially",
	examples: [],
	perms: autodelete_perms,
});

nr.globalCommand(
	"/help/autodelete/add",
	"autodelete add",
	{
		usage: "autodelete add {Required|{Duration}} {Required|{Enum|prefix|user|channel|role}}",
		description:
			"create an autodelete rule. autodelete rules will delete messages that match a certain rule, such as those from a specific user or in a specific channel.",
		extendedDescription: `{UsageSummary|/help/autodelete/add/prefix}
{UsageSummary|/help/autodelete/add/user}
{UsageSummary|/help/autodelete/add/channel}
{UsageSummary|/help/autodelete/add/role}`,
		examples: [],
		perms: autodelete_perms,
	},
	nr.passthroughArgs,
	async ([cmd], info) => {
		if (!info.db) {
			return await info.error(
				messages.failure.command_cannot_be_used_in_pms(info),
			);
		}
		const root_ap = await AP(
			{ info, cmd, partial: true, help: "/help/autodelete/add" },
			a.duration(),
			a.enum("prefix", "user", "channel", "role", "textonly"),
		);
		if (!root_ap) return;
		const [duration, mode] = root_ap.result;

		cmd = root_ap.remaining;
		let autodeleteInfo: AutodeleteRuleNoID;
		if (mode === "prefix") {
			const prefix = cmd;
			if (!prefix) return await info.error("Expected prefix bad");
			autodeleteInfo = { type: "prefix", prefix, duration };
		} else if (mode === "user") {
			const ap = await AP(
				{ info, cmd, help: "/help/autodelete/add/user" },
				a.user(),
			);
			if (!ap) return;
			const [user] = ap.result;
			autodeleteInfo = { type: "user", user: user.id, duration };
		} else if (mode === "channel") {
			const ap = await AP(
				{ info, cmd, help: "/help/autodelete/add/channel" },
				a.channel(),
			);
			if (!ap) return;
			const [channel] = ap.result;
			autodeleteInfo = { type: "channel", channel: channel.id, duration };
		} else if (mode === "textonly") {
			const ap = await AP(
				{ info, cmd, help: "/help/autodelete/add/channel" },
				a.channel(),
			);
			if (!ap) return;
			const [channel] = ap.result;
			autodeleteInfo = {
				type: "textonly",
				channel: channel.id,
				duration,
			};
		} else if (mode === "role") {
			const ap = await AP(
				{ info, cmd, help: "/help/autodelete/add/role" },
				...a.role(),
			);
			if (!ap) return;
			const [role] = ap.result;
			autodeleteInfo = { type: "role", role: role.id, duration };
		} else {
			assertNever(mode);
		}

		const autodeleteLimit = await info.db.getAutodeleteLimit();
		if ((await info.db.getAutodelete()).rules.length >= autodeleteLimit)
			return await info.error(
				"This server has reached its autodelete limit (" +
					autodeleteLimit +
					").\n> List autodelete rules with /autodelete list and remove any you aren't using with /autodelete remove\n> If you really need more, ask on the support server and include your server id which is `" +
					info.guild?.id +
					"`\n> <https://discord.gg/fYFZCaG25k>",
			); // !!!
		const autodeleteID = await info.db.addAutodelete(autodeleteInfo);
		return await info.success(
			"These types of messages will be automatically deleted after " +
				durationFormat(duration) +
				".\n> To remove this rule, `ip!autodelete remove " +
				autodeleteID +
				"`", // !!!
		);
	},
);

nr.globalCommand(
	"/help/autodelete/restrict",
	"autodelete restrict",
	{
		usage: "autodelete restrict {Required|autodelete #} {Required|roles to restrict}",
		description:
			"Restrict an autodelete rule so it only applies to people with certain roles",
		examples: [],
		perms: { runner: autodelete_perms.runner },
	},
	nr.list(nr.a.number(), ...nr.a.role()),
	async ([number, role], info) => {
		return info.error("Not implemented yet");
	},
);

nr.globalCommand(
	"/help/autodelete/bypass",
	"autodelete bypass",
	{
		usage: "autodelete bypass {Required|autodelete #} {Required|roles to restrict}",
		description:
			"Set roles to bypass a certain autodelete rule automatically.",
		extendedDescription:
			"People with manage messages perms can always use \\{\\{DoNotDelete\\}\\} in their" +
			"messages to manually bypass autodelete even if no bypass roles are set for that rule",
		examples: [],
		perms: { runner: autodelete_perms.runner },
	},
	nr.list(nr.a.number(), ...nr.a.role()),
	async ([number, role], info) => {
		return info.error("Not implemented yet");
	},
);
