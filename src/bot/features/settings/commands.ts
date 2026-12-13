// UX PROPOSAL: /set and `ip!set …` moved to /settings → General (settings/home.ts). Each
// old command says where it went, whatever was typed after it.

import { GENERAL, moved } from "../channels/removed";

export const commands = [
	"set prefix",
	"prefix",
	"fun",
	"set showerrors",
	"set show errors",
	"set showunknowncommand",
	"set show unknown command",
	"set managebotrole",
].map((name) => moved(name, GENERAL));
