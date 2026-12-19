// Speedrun: records and rules from speedrun.com for the server's game.

import { slashGroup, type Feature } from "../../framework";
import { commands, movedSlashCommands, speedrunButtons } from "./commands";
import { docsPages } from "./docs";
import { speedrunArea, speedrunCommand, speedrunPanel } from "./panel";

export const speedrun: Feature = {
	name: "speedrun",
	settingsArea: speedrunArea,
	commands: [speedrunCommand, ...commands],
	slashGroups: [slashGroup("speedrun", (t) => t.speedrun.slashGroup)],
	movedSlash: movedSlashCommands,
	elements: [speedrunPanel],
	routes: [speedrunButtons],
	docsPages,
};
export { en as stringsEn } from "./strings.en";
