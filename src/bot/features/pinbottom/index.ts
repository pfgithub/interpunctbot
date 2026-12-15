// pinbottom: a message kept at the bottom of a channel, posted again after new messages; set
// on its /settings page (panel.ts).

import type { Feature } from "../../framework";
import { pinbottomCommand, pinbottomPanel } from "./panel";
import { repostAfterMessage } from "./repost";

export const pinbottom: Feature = {
	name: "pinbottom",
	commands: [pinbottomCommand],
	elements: [pinbottomPanel],
	events: { message: { run: repostAfterMessage } },
};
