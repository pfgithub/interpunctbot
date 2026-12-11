// Settings: /set and `ip!set …`, and turning fun on or off. The help page that lists them
// (/help/configuration) is still registered by src/commands/settings.ts until features can
// have docs pages of their own.

import { slashGroup, type Feature } from "../../framework";
import { commands } from "./commands";

export const settings: Feature = {
	name: "settings",
	commands,
	slashGroups: [
		slashGroup("set", "Change inter·punct's settings for this server."),
	],
};
