// Help: the help, about and invite commands, the welcome a new server gets
// (onboarding.ts), and the docs pages that aren't a command's.

import type { Feature } from "../../framework";
import { argPages } from "./arg-pages";
import { commands } from "./commands";
import { helpHomePage } from "./catalog";
import { helpPages } from "./pages";
import { helpPageButton, helpPanel } from "./panel";
import { onboardingRoutes, welcomeNewServer } from "./onboarding";

export const help: Feature = {
	name: "help",
	commands,
	elements: [helpPanel],
	routes: [...onboardingRoutes, helpPageButton],
	events: { guildJoined: welcomeNewServer },
	docsPages: [helpHomePage, ...helpPages, ...argPages],
};

export { mentionReply, unknownCommandFallbacks } from "./unknown-command";
export { HELP_CATEGORIES } from "./catalog";
export { en as stringsEn } from "./strings.en";
