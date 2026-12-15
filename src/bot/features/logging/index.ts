// Logging was removed (Discord policy changes); its commands stay so that old habits get
// an answer.

import type { Feature } from "../../framework";
import { commands } from "./commands";
import { loggingPage } from "./docs";

export const logging: Feature = {
	name: "logging",
	commands,
	docsPages: [loggingPage],
};
