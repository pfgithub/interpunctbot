// Every feature on the command framework (src/bot/framework). Ported features are added
// here, one line each.

import type { Feature } from "../framework";
import { autodelete } from "./autodelete";
import { channels } from "./channels";
import { frameworkTest } from "./fwtest";

export const features: Feature[] = [
	autodelete,
	channels,
	// only for the framework's scenario tests
	...(process.env.INTERPUNCT_TEST_FEATURE === "1" ? [frameworkTest] : []),
];
