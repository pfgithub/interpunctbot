// Channel tools: purge, slowmode, send, spoiler, and the notices for removed commands.

import { slashGroup, type Feature } from "../../framework";
import { purge } from "./purge";
import { removedCommands } from "./removed";
import { send } from "./send";
import { slowmodeSet } from "./slowmode";
import { spoiler } from "./spoiler";

export const channels: Feature = {
	name: "channels",
	commands: [purge, slowmodeSet, send, ...spoiler, ...removedCommands],
	slashGroups: [slashGroup("slowmode", "Configure slowmode")],
};
