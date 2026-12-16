// /emoji: who may use one of the server's custom emojis (Discord's emoji roles), and the
// notices for the old emoji restrict / unrestrict / inspect.

import type { Feature } from "../../framework";
import { commands, emojiPanel } from "./commands";
import { docsPages } from "./docs";

export const emoji: Feature = {
	name: "emoji",
	commands,
	elements: [emojiPanel],
	docsPages,
};
export { en as stringsEn } from "./strings.en";
