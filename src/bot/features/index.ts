// Every feature on the command framework (src/bot/framework). Ported features are added
// here, one line each.

import type { Feature } from "../framework";
import { autoban } from "./autoban";
import { autodelete } from "./autodelete";
import { channels } from "./channels";
import { customCommands } from "./customCommands";
import { frameworkTest } from "./fwtest";
import { discordFeaturesTest } from "./fwtest/discord";
import { settings } from "./settings";
import { tickets } from "./tickets";
import { pinbottomHooks, quickrankHooks, ticketHooks } from "./unported";

export const features: Feature[] = [
	autodelete,
	channels,
	settings,
	autoban,
	tickets,
	customCommands,
	// the event hooks of features not ported yet, in today's order: tickets, then
	// pinbottom (messages) and quickrank (reactions)
	ticketHooks,
	pinbottomHooks,
	quickrankHooks,
	// only for the framework's scenario tests
	...(process.env.INTERPUNCT_TEST_FEATURE === "1"
		? [frameworkTest, discordFeaturesTest]
		: []),
];
