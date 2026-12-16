// pinbottom: a message kept at the bottom of a channel, posted again after new messages; set
// on its /settings page (panel.ts).

import type { Feature } from "../../framework";
import { pinbottomCommand, pinbottomPanel, pinbottomArea } from "./panel";
import { repostAfterMessage } from "./repost";
import { pinbottomSetup } from "./storage";

export const pinbottom: Feature = {
	name: "pinbottom",
	settingsArea: pinbottomArea,
	commands: [pinbottomCommand],
	elements: [pinbottomPanel],
	events: { message: { run: repostAfterMessage } },
	setupCounts: [pinbottomSetup],
};
export { en as stringsEn } from "./strings.en";
