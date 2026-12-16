// Notices for the old /set and `ip!set …` commands: each says its setting is in /settings →
// General (home.ts), whatever was typed after it, and `set managebotrole` says there is no
// bot manager role.

import {
	moved,
	retired,
	type Command,
	type MovedTo,
	callOf,
	markup,
} from "../../framework";
import { settingsCommand } from "./home";

/** where the old /set settings are now */
const general: MovedTo = async (ctx) =>
	markup`Open ${await callOf(ctx, settingsCommand)}, then **General**.`;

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
	].map((name) => moved(name, general)),
	retired(
		"set managebotrole",
		"I don't have a bot manager role anymore. Changing my settings needs the **Manage Server** permission, which a server admin gives to a role in Server Settings → Roles.",
	),
];
