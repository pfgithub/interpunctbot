// Debug: commands that check the bot answers, /diagnose, and the bot owner's commands.

import type { Feature } from "../../framework";
import { debugCommands } from "./commands";
import { diagnose } from "./diagnose";

export const debug: Feature = {
	name: "debug",
	commands: [...debugCommands, diagnose],
};
