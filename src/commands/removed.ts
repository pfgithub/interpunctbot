import * as nr from "../NewRouter";
import { messages } from "../../messages";
import { perr } from "../lib/errors";

nr.globalCommand(
	"/help/depricated/spoiler",
	"spoiler",
	{
		usage: "spoiler {Required|message}",
		description: "send a spoiler",
		examples: [],
		perms: {
			raw_message: true,
			bot: ["manage_messages"],
		},
	},
	nr.passthroughArgs,
	async ([msgt], info) => {
		let msg = msgt;
		if (msg && !msg.includes("||")) {
			msg = "||" + msg + "||";
		}
		msg = info.message.author.toString() + " sent a spoiler: " + msg;
		const attch = [...(info.raw_message?.attachments.values() ?? [])];
		if (attch.length === 0) return info.error("Attach an image.");
		if (attch.length > 1) return info.error("Attach only one image.");
		await info.channel.send({
			content: msg,
			files: [
				{
					attachment: attch[0].url,
					name: "SPOILER_" + (attch[0].name ?? "spoiler"),
					spoiler: true,
				},
			],
			allowedMentions: { parse: [], roles: [], users: [] },
		});
		perr(info.message.delete(), "Deleting original message for spoiler");
		// if(er) send message...
	},
);

depricate("spaceChannels", "channels spacing", "2.0"); // 1.0 -> 2.0
remove(
	"channels spacing",
	"Unfortunately, discord has removed the ability for bots to put spaces in channel names.",
);
nr.globalAlias("send", "channels sendMany");

// usage.add("channels", require("./src/commands/channelmanagement")); !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

// router.add("help", [], async (cmd, info, next) => {
// 	await info.result(
// 		messages.help(info, info.db ? await info.db.getLists() : {}),
// 	);
// });

nr.globalAlias("messages set welcome", "settings events welcome");
nr.globalAlias("messages set goodbye", "settings events goodbye");
nr.globalAlias("log download", "downloadLog");
nr.globalAlias("log reset", "resetLog");
remove("listRoles", "3.0");
remove(
	"settings listroles",
	"Discord now has a builtin way for you to get the ID of roles by right clicking a role in the Roles section of settings. Also, most interpunct commands will now accept a role name instead of ID.",
	"3.0",
);

function depricate(oldcmd: string, newcmd: string, version = "3.0") {
	nr.globalCommand(
		"/help/depricated/" + oldcmd.toLowerCase().replace(" ", "/"),
		oldcmd.toLowerCase(),
		{
			usage: oldcmd.toLowerCase(),
			description: "depricated",
			examples: [],
			perms: {},
		},
		nr.list(),
		async ([], info) => {
			return await info.error(
				`\`${oldcmd}\` has been renamed to \`${newcmd}\` as part of Interpunct Bot ${version}. See \`help\` for more information. Join the support server in \`about\` if you have any issues.`,
			);
		},
	);
}

function remove(oldcmd: string, reason: string, version = "3.0") {
	nr.globalCommand(
		"/help/removed/" + oldcmd.toLowerCase(),
		oldcmd.toLowerCase(),
		{
			usage: oldcmd.toLowerCase(),
			description: "removed",
			examples: [],
			perms: {},
		},
		nr.passthroughArgs,
		async ([], info) => {
			return await info.error(
				messages.failure.command_removed(info, oldcmd, version, reason),
			);
		},
	);
}

depricate("settings prefix", "set prefix [new prefix]");
depricate("settings lists", "lists [add/edit/remove]");
depricate("settings discmoji", "emoji");
depricate("settings rankmoji", "emoji");
remove(
	"settings permreplacements",
	"Permreplacements were never tested and probably didn't work.",
);
remove(
	"vote",
	"Discord has built-in polls now: use the + button next to the message box, then Create Poll.",
	"2026-12-11",
);
remove(
	"vote2",
	"Discord has built-in polls now: use the + button next to the message box, then Create Poll.",
	"2026-12-11",
);
remove("spyfall", "Spyfall was removed.", "2026-12-11");
depricate("settings speedrun", "speedrun <add/remove/default>");
depricate("settings nameScreening", "autoban");
depricate("settings logging", "log <enable/disable>");
depricate("settings events", "messages");
depricate(
	"settings unknownCommandMessages",
	"set show unknown command [always/admins/never]",
);
depricate(
	"settings commandFailureMessages",
	"set show errors [always/admins/never]",
);
depricate("settings autospaceChannels", "space channels automatically");
depricate("settings", "help");

/*

# ip!settings prefix [new prefix...]
# ip!settings lists [list] [pastebin id of list|remove]
# ip!settings discmoji restrict [role id] [emoji|emoji id]
# ip!settings discmoji unrestrict [role id] [emoji|emoji id]
# ip!settings discmoji list [emoji|emoji id]
 @ ip!settings rankmoji
 @ ip!settings rankmoji add [role id] [emoji]
 @ ip!settings rankmoji remove [role id|emoji]
 @ ip!settings rankmoji channel [channel]
# ip!settings permreplacements
# ip!settings permreplacements set [perm] [replacementID]
# ip!settings permreplacements remove [perm]
# ip!settings speedrun [abbreviation] [category]
# ip!settings nameScreening
# ip!settings nameScreening add [name parts...]
# ip!settings nameScreening remove [name parts...]
# ip!settings logging [true|false]
# ip!settings events welcome [none|welcome @s/%s message...]
# ip!settings events goodbye [none|goodbye @s/%s message...]
# ip!settings unknownCommandMessages [true|false]
# ip!settings commandFailureMessages [true|false]
# ip!settings autospaceChannels [true|false]
# ip!settings listRoles [true|false]
# ip!ping
# ip!speedrun rules [category...]
# ip!speedrun leaderboard [top how many?] [category...]
# ip!log download
# ip!log reset
 @ ip!purge [msgs to delete]
# ip!spoiler [message...]
# ip!channels spacing [space|dash]
# ip!channels sendMany [...message] [#channels #to #send #to]
# ip!about
# ip!crash
*/
