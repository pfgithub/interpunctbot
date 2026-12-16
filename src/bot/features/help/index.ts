// Help: the help, about and invite commands and the docs pages that aren't a command's.

import type { Feature } from "../../framework";
import { argPages } from "./arg-pages";
import { commands } from "./commands";
import { helpHomePage } from "./catalog";
import { helpPages } from "./pages";
import { helpPanel } from "./panel";

export const help: Feature = {
	name: "help",
	commands,
	elements: [helpPanel],
	docsPages: [helpHomePage, ...helpPages, ...argPages],
};

export { mentionReply, unknownCommandFallbacks } from "./unknown-command";
export { HELP_CATEGORIES } from "./catalog";
