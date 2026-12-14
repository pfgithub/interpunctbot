// A member's own choices on a server (/preferences), and where the features read them:
// which questions they told the bot not to ask again (storage.ts).

import type { Feature } from "../../framework";
import { preferenceButton, preferencesCommand } from "./command";

export const preferences: Feature = {
	name: "preferences",
	commands: [preferencesCommand],
	routes: [preferenceButton],
};
