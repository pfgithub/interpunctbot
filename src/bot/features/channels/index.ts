// Channel tools: purge, slowmode, send, spoiler, the notices for removed commands, and
// the channels topic page.

import type { Feature } from "../../framework";
import { docsPages } from "./docs";
import { answerRoute, purge } from "./purge";
import { removedCommands } from "./removed";
import { send, sendMoved } from "./send";
import {
	removedCommands as slowmodeMoved,
	slowmode,
	undoRoute,
} from "./slowmode";
import { spoilerCommands } from "./spoiler";

export const channels: Feature = {
	name: "channels",
	commands: [
		purge,
		slowmode,
		...slowmodeMoved,
		send,
		...sendMoved,
		...spoilerCommands,
		...removedCommands,
	],
	routes: [answerRoute, undoRoute],
	docsPages,
};
export { en as stringsEn } from "./strings.en";
