// pinbottom: a message kept at the bottom of a channel, posted again after new messages.

import type { Feature } from "../../framework";
import { pinbottom as command } from "./command";
import { onMessage } from "./repost";

export const pinbottom: Feature = {
	name: "pinbottom",
	commands: [command],
	events: { message: { run: onMessage } },
};
