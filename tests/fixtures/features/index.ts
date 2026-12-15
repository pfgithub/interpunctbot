// The framework's test features, which scenario tests and the demo (--test-features) give
// the bot with `extraFeatures: ["test"]` (tests/harness/start-bot.ts, src/bot/main.ts).
// Built with the bot by tsconfig.test-build.json; the bot itself doesn't have them.

import type { Feature } from "../../../src/bot/framework";
import { frameworkTest } from "./fwtest";
import { discordFeaturesTest } from "./fwtest/discord";

export function extendFeatures(features: Feature[]): Feature[] {
	return [...features, frameworkTest, discordFeaturesTest];
}
