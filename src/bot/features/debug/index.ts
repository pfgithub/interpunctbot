// Debug: commands that check the bot answers, /diagnose, the bot owner's commands, and
// sample components (samples.ts).

import { raw, renamed, type Feature } from "../../framework";
import type { ChannelId, MessageId } from "../../../lib/snowflake";
import { reportRestart, restartMarkerPath } from "./restart";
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
	events: {
		// after an ip!restart, the process that finds the marker edits its message
		ready: (ctx) =>
			reportRestart(
				restartMarkerPath(),
				(channel, message, content) =>
					ctx.discord.editText(
						channel as ChannelId,
						message as MessageId,
						raw(content),
					),
				ctx.now(),
			),
	},
};
