// Debug: commands that check the bot answers, /diagnose, the bot owner's commands, and
// sample components (samples.ts).

import { renamed, type Feature } from "../../framework";
import { debugCommands } from "./commands";
import { diagnose } from "./diagnose";
import {
	badEmojiRetrySample,
	inertMenuSample,
	selectMenuSample,
	selectMenuSampleButton,
	selectMenuSamplePick,
} from "./samples";

export const debug: Feature = {
	name: "debug",
	commands: [
		...debugCommands,
		diagnose,
		selectMenuSample,
		inertMenuSample,
		renamed("help2", "inertmenu"),
	],
	routes: [selectMenuSampleButton, selectMenuSamplePick, badEmojiRetrySample],
};
