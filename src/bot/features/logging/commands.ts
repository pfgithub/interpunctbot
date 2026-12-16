// Message logging was removed (Discord's rules for message logs changed). Its old commands
// stay as notices, so someone who remembers them is told it's gone and what to use.

import { retired, type Command } from "../../framework";

export const commands: Command[] = [
	"log download",
	"downloadlog",
	"log reset",
	"resetlog",
	"log disable",
	"log enable",
	// the old settings command's logging setting
	"settings logging",
].map((name) => retired(name, async (ctx) => ctx.t.logging.gone));
