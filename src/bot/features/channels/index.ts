// Channel tools: purge, slowmode, send, spoiler, the notices for removed commands, and
// the channels topic page.

import { slashGroup, type Feature } from "../../framework";
import { channelsPage } from "./docs";
import { answerRoute, purge } from "./purge";
import { removedCommands } from "./removed";
import { send } from "./send";
import { slowmodeSet } from "./slowmode";
import { spoilerCommands } from "./spoiler";

export const channels: Feature = {
	name: "channels",
	commands: [
		purge,
		slowmodeSet,
		send,
		...spoilerCommands,
		...removedCommands,
	],
	slashGroups: [slashGroup("slowmode", "Change a channel's slowmode.")],
	routes: [answerRoute],
	docsPages: [channelsPage],
};
