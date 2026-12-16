// Speedrun: records and rules from speedrun.com for the server's game.

import type { Feature } from "../../framework";
import { commands, speedrunButtons } from "./commands";
import { docsPages } from "./docs";
import { speedrunArea, speedrunCommand, speedrunPanel } from "./panel";

export const speedrun: Feature = {
	name: "speedrun",
	settingsArea: speedrunArea,
	commands: [speedrunCommand, ...commands],
	elements: [speedrunPanel],
	routes: [speedrunButtons],
	docsPages,
};
export { en as stringsEn } from "./strings.en";
