// emoji restrict / unrestrict / inspect: which roles may use one of the server's custom
// emojis (Discord's emoji roles).

import type { Feature } from "../../framework";
import { commands } from "./commands";
import { emojiPage } from "./docs";

export const emoji: Feature = {
	name: "emoji",
	commands,
	docsPages: [emojiPage],
};
