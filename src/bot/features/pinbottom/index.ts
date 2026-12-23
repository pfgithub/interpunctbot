// pinbottom: a message pinned at the bottom of a channel, posted again after new messages; set
// on its /settings page (panel.ts).

import { callOf, movedSlash, type Feature } from "../../framework";
import { pinbottomCommand, pinbottomPanel, pinbottomArea } from "./panel";
import { repostAfterMessage } from "./repost";
import { pinbottomSetup } from "./storage";

export const pinbottom: Feature = {
	name: "pinbottom",
	settingsArea: pinbottomArea,
	commands: [pinbottomCommand],
	movedSlash: [
		movedSlash(
			"msgs pinbottom",
			async (ctx) =>
				ctx.t.pinbottom.command.renamed(
					await callOf(ctx, pinbottomCommand),
				),
			"pinbottom",
		),
	],
	elements: [pinbottomPanel],
	events: { message: { run: repostAfterMessage } },
	setupCounts: [pinbottomSetup],
};
export { en as stringsEn } from "./strings.en";
