// Every feature on the command framework (src/bot/framework), one line each. The order
// matters where the comments below say so.

import type { Feature } from "../framework";
import { autoban } from "./autoban";
import { autodelete } from "./autodelete";
import { channels } from "./channels";
import { customCommands } from "./customCommands";
import { debug } from "./debug";
import { emoji } from "./emoji";
import { fun } from "./fun";
import { frameworkTest } from "./fwtest";
import { discordFeaturesTest } from "./fwtest/discord";
import { games } from "./games";
import { msgtools } from "./msgtools";
import { panels } from "./panels";
import { pinbottom } from "./pinbottom";
import { quickrank } from "./quickrank";
import { help } from "./help";
import { logging } from "./logging";
import { speedrun } from "./speedrun";
import { settings } from "./settings";
import { tickets } from "./tickets";
import { welcome } from "./welcome";

export const features: Feature[] = [
	autodelete,
	debug,
	emoji,
	help,
	logging,
	speedrun,
	channels,
	settings,
	// member-add hooks run in this order: autoban's ban, then welcome's message
	autoban,
	tickets,
	customCommands,
	fun,
	games,
	panels,
	// /msgs is welcome's, pinbottom's and msgtools' commands, in this order
	welcome,
	// message hooks run in this order: tickets (transcripts), then pinbottom; reaction
	// hooks: tickets, then quickrank
	pinbottom,
	msgtools,
	quickrank,
	// only for the framework's scenario tests
	...(process.env.INTERPUNCT_TEST_FEATURE === "1"
		? [frameworkTest, discordFeaturesTest]
		: []),
];
