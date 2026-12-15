// Notices for the old /set and `ip!set …` commands: each says its setting is in /settings →
// General (home.ts), whatever was typed after it, and `set managebotrole` says there is no
// bot manager role.

import { GENERAL, moved, retired } from "../channels/removed";

export const commands = [
	...[
		"set prefix",
		"prefix",
		"fun",
		"set showerrors",
		"set show errors",
		"set showunknowncommand",
		"set show unknown command",
	].map((name) => moved(name, GENERAL)),
	retired(
		"set managebotrole",
		"I don't have a bot manager role anymore. Changing my settings needs the **Manage Server** permission, which a server admin gives to a role in Server Settings → Roles.",
	),
];
