// help, about and invite: help and about open the help panel (panel.ts, which has the
// help command too); invite answers with the link (onboarding.ts).

import { command } from "../../framework";
import { helpCommand, openHelp } from "./panel";
import { invite } from "./onboarding";

const about = command({
	name: "about",
	slash: false,
	docs: {
		description:
			"Show who runs inter·punct, the invite link and the support server.",
		examples: ["about"],
	},
	args: {},
	run: (ctx) => openHelp(ctx, "/about"),
});

export const commands = [helpCommand, about, invite];
