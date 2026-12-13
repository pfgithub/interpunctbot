// UX PROPOSAL: /set and `ip!set …` moved to /settings → General (settings/home.ts). Each
// old command says where it went, whatever was typed after it. The bot manager role is
// gone: `set managebotrole` says so.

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
