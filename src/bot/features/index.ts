// Every feature on the command framework (src/bot/framework), one line each. The order
// matters where the comments below say so.

import type { Bot } from "../app";
import type { Feature } from "../framework";
import { autoban } from "./autoban";
import { autodelete } from "./autodelete";
import { channels } from "./channels";
import { customCommands } from "./custom-commands";
import { debug } from "./debug";
import { emoji } from "./emoji";
import { fun } from "./fun";
import { frameworkTest } from "./fwtest";
import { pictureTests } from "./pictest";
import { discordFeaturesTest } from "./fwtest/discord";
import { games } from "./games";
import { msgtools } from "./msgtools";
import { panels } from "./panels";
import { pinbottom } from "./pinbottom";
import { preferences } from "./preferences";
import { quickrank } from "./quickrank";
import { help } from "./help";
import { logging } from "./logging";
import { speedrun } from "./speedrun";
import { settings } from "./settings";
import { tickets } from "./tickets";
import { withUxSamples } from "./uxsamples";
import { welcome } from "./welcome";

/** The bot's features, given what the test-only ones need (the picture tests talk to Discord directly). */
export function featureList({ core }: Pick<Bot, "core">): Feature[] {
	const all: Feature[] = [
		autodelete,
		debug,
		emoji,
		help,
		logging,
		speedrun,
		channels,
		settings,
		preferences,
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
		// picture tests for a testing bot (owners only), never for users
		...(process.env.INTERPUNCT_PICTURE_TESTS === "1"
			? [pictureTests(core)]
			: []),
	];

	// the UX style guide's samples replace four commands' answers: only in the demo
	// (`npm run demo -- --ux-samples`) and the samples' tests
	return process.env.INTERPUNCT_UX_SAMPLES === "1" ? withUxSamples(all) : all;
}
