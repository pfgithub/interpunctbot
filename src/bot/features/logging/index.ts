// Logging was removed (Discord policy changes); its commands stay as notices so that old
// habits get an answer.

import type { Feature } from "../../framework";
import { commands } from "./commands";
import { docsPages } from "./docs";

export const logging: Feature = {
	name: "logging",
	commands,
	docsPages,
};
export { en as stringsEn } from "./strings.en";
