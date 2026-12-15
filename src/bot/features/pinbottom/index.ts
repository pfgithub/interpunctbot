// pinbottom: a message kept at the bottom of a channel, posted again after new messages; set
// on its /settings page (panel.ts).

import type { Feature } from "../../framework";
import { pinbottomCommand, pinbottomPanel } from "./panel";
import { createReposter } from "./repost";

/** The feature, with the bot process's reposting timers. */
export function pinbottom(): Feature {
	const reposter = createReposter();
	return {
		name: "pinbottom",
		commands: [pinbottomCommand],
		elements: [pinbottomPanel],
		events: { message: { run: reposter.afterMessage } },
	};
}
