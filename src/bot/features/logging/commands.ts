// Message logging was removed (Discord's rules for message logs changed). Its old commands
// stay as notices, so someone who remembers them is told it's gone and what to use.

import { retired, type Command } from "../../framework";

/** What every old log command (and `settings logging`) answers after "isn't a command anymore." */
const LOGS_GONE =
	"I stopped keeping message logs when Discord's rules for them changed, so there's nothing to download, reset or turn on or off. If you need a message log, another bot can keep one.";

export const commands: Command[] = [
	"log download",
	"downloadlog",
	"log reset",
	"resetlog",
	"log disable",
	"log enable",
	// the old settings command's logging setting
	"settings logging",
].map((name) => retired(name, LOGS_GONE));
