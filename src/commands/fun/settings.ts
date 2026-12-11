import { messages } from "../../../messages";
import * as nr from "../../NewRouter";

nr.globalCommand(
	"/help/fun/config",
	"fun",
	{
		usage: "fun {Required|{Enum|enable|disable}}",
		description: "enables or disables fun and games",
		examples: [
			{
				in: "fun disable",
				out: "{Emoji|success} Fun is no longer allowed on this server.",
			},
		],
		perms: { runner: ["manage_bot"] },
	},
	nr.list(nr.a.enum("enable", "disable")),
	async ([mode], info) => {
		if (!info.db) {
			return await info.error(
				messages.failure.command_cannot_be_used_in_pms(info),
			);
		}
		if (mode === "enable") {
			await info.db.setFunEnabled(true);
			return await info.success(messages.fun.fun_has_been_enabled(info));
		} else if (mode === "disable") {
			await info.db.setFunEnabled(false);
			return await info.success(messages.fun.fun_has_been_disabled(info));
		}
		return await info.docs("/help/fun/config", "usage");
	},
);

// ------------------- MINESWEEPER -----------------------

/////////////////////////////////////
// WARNING. Viewing the code below //
//   may be bad. Viewer discretion //
//   advised.                      //
/////////////////////////////////////

// TODO: rewrite this and make it support revealing the top left by default as
// well as batching together groups of mines so they aren't all over the place.

// Or code golf it instead. Maybe the code will be more readable.
