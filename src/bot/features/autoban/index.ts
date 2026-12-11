// Autoban: ban members who join with certain words in their name: the commands, and the
// ban on join (a member-add hook, which runs before welcome's: see features/index.ts).

import type { Feature } from "../../framework";
import { commands } from "./commands";
import { autobanOnJoin } from "./join";

export const autoban: Feature = {
	name: "autoban",
	commands,
	events: { memberAdd: autobanOnJoin },
};
