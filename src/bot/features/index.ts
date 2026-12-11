// Every feature on the command framework (src/bot/framework). Ported features are added
// here, one line each.

import type { Feature } from "../framework";
import { autoban } from "./autoban";
import { autodelete } from "./autodelete";
import { channels } from "./channels";
import { frameworkTest } from "./fwtest";
import { discordFeaturesTest } from "./fwtest/discord";
import { msgtools } from "./msgtools";
import { pinbottom } from "./pinbottom";
import { settings } from "./settings";
import { tickets } from "./tickets";
import { quickrankHooks, ticketHooks } from "./unported";
import { welcome } from "./welcome";

export const features: Feature[] = [
	autodelete,
	channels,
	settings,
	autoban,
	tickets,
	// /msgs is welcome's, pinbottom's and msgtools' commands, in this order
	welcome,
	// message hooks run in this order: ticket transcripts, then pinbottom; reaction hooks:
	// tickets, then quickrank
	ticketHooks,
	pinbottom,
	msgtools,
	quickrankHooks,
	// only for the framework's scenario tests
	...(process.env.INTERPUNCT_TEST_FEATURE === "1"
		? [frameworkTest, discordFeaturesTest]
		: []),
];
