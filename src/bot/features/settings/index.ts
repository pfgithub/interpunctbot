// Settings: /settings, the panel for everything inter·punct is set up with (home.ts), which
// lists the areas the features give (Feature.settingsArea); the notices of the old /set
// commands, which point to it; and its help page (docs.ts).

import type { Feature } from "../../framework";
import { removedCommands } from "./removed";
import { docsPages } from "./docs";
import {
	generalArea,
	generalPanel,
	openAreaButton,
	settingsCommand,
	settingsHome,
} from "./home";
import { prefixSetup } from "./storage";

export const settings: Feature = {
	name: "settings",
	commands: [settingsCommand, ...removedCommands],
	elements: [settingsHome, generalPanel],
	routes: [openAreaButton],
	docsPages,
	setupCounts: [prefixSetup],
	settingsArea: generalArea,
};

/** For the areas' pages ("‹ All settings") and help's Open buttons. */
export { areaButton, openSettings } from "./home";
export { en as stringsEn } from "./strings.en";
