// Speedrun: records and rules from speedrun.com for the server's game.

import type { Feature } from "../../framework";
import { commands } from "./commands";
import { speedrunPage } from "./docs";

export const speedrun: Feature = {
	name: "speedrun",
	commands,
	docsPages: [speedrunPage],
};
