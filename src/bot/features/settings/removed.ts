// Notices for the old /set and `ip!set …` commands: each says its setting is in /settings →
// General (home.ts), whatever was typed after it, and `set managebotrole` says there is no
// bot manager role.

import {
	moved,
	retired,
	type Command,
	type MovedTo,
	callOf,
} from "../../framework";
import { settingsCommand } from "./home";

/** where the old /set settings are now */
const general: MovedTo = async (ctx) =>
	ctx.t.settings.removed.general(await callOf(ctx, settingsCommand));

export const removedCommands: Command[] = [
	...[
		"set prefix",
		"prefix",
		"fun",
		"set showerrors",
		"set show errors",
		"set showunknowncommand",
		"set show unknown command",
		// the old `settings` command's
		"settings prefix",
		"settings unknownCommandMessages",
		"settings commandFailureMessages",
	].map((name) => moved(name, general, "general")),
	retired(
		"set managebotrole",
		async (ctx) => ctx.t.settings.removed.noBotManagerRole,
	),
];
