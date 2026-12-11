import * as nr from "../NewRouter";
import { messages } from "../../messages";

// The other removed-command notices are framework commands (src/bot/features/channels/
// removed.ts). The `settings …` ones stay here while the old aliases `settings events
// welcome`/`goodbye` (G9's) are on the old router: a framework name can't share its first
// words with an old router name.

nr.globalAlias("messages set welcome", "settings events welcome");
nr.globalAlias("messages set goodbye", "settings events goodbye");
nr.globalAlias("log download", "downloadLog");
nr.globalAlias("log reset", "resetLog");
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
