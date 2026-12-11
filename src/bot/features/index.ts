// Every feature on the command framework (src/bot/framework). Ported features are added
// here, one line each.

import type { Feature } from "../framework";
import { autoban } from "./autoban";
import { autodelete } from "./autodelete";
import { frameworkTest } from "./fwtest";
import { settings } from "./settings";

export const features: Feature[] = [
	autodelete,
	settings,
	autoban,
	// only for the framework's scenario tests
	...(process.env.INTERPUNCT_TEST_FEATURE === "1" ? [frameworkTest] : []),
];
