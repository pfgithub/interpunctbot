// Help: the help, about and invite commands and the docs pages that aren't a command's.

import type { Feature } from "../../framework";
import { argPages } from "./arg-pages";
import { helpCommands } from "./commands";
import { helpHomePage } from "./catalog";
import { helpPages } from "./pages";

export const help: Feature = {
	name: "help",
	commands: helpCommands,
	docsPages: [helpHomePage, ...helpPages, ...argPages],
};
