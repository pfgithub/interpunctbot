// Every feature on the command framework (src/bot/framework). Ported features are added
// here, one line each.

import type { Feature } from "../framework";
import { autodelete } from "./autodelete";
import { debug } from "./debug";
import { emoji } from "./emoji";
import { frameworkTest } from "./fwtest";
import { help } from "./help";
import { logging } from "./logging";
import { speedrun } from "./speedrun";

export const features: Feature[] = [
	autodelete,
	debug,
	emoji,
	help,
	logging,
	speedrun,
	// only for the framework's scenario tests
	...(process.env.INTERPUNCT_TEST_FEATURE === "1" ? [frameworkTest] : []),
];
