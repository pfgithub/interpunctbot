// Every feature on the command framework (src/bot/framework), one line each. The order
// matters where the comments below say so.

import type { Bot } from "../app";
import type { Feature } from "../framework";
import { autoban } from "./autoban";
import { applyingRules } from "./autodelete";
import { channels } from "./channels";
import { customCommands } from "./custom-commands";
import { debug } from "./debug";
import { emoji } from "./emoji";
import { fun } from "./fun";
import { pictureTests } from "./pictest";
import { games } from "./games";
import { msgtools } from "./msgtools";
import { panels } from "./panels";
import { pinbottom } from "./pinbottom";
import { quickrank } from "./quickrank";
import { help } from "./help";
import { logging } from "./logging";
import { speedrun } from "./speedrun";
import { settings } from "./settings";
import { styles } from "./styles";
import { tickets } from "./tickets";
import { welcome } from "./welcome";
import { env } from "../../env";

/**
 * The bot's features, given what the picture tests need (they talk to Discord directly)
 * and when the bot became ready (fun's stats). The tests and the demo add their own
 * (src/bot/main.ts).
 */
export function featureList({
	core,
	rest,
	readyTime,
	processStats,
	timedEvents,
	usage,
}: Pick<
	Bot,
	"core" | "rest" | "readyTime" | "processStats" | "timedEvents" | "usage"
>): Feature[] {
	return [
		applyingRules({ rest, timedEvents, usage }),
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
		fun({ readyTime, processStats }),
		// hidden: samples of every message style, for the owner (styles/index.ts)
		styles,
		games(),
		panels,
		// /msgs is welcome's, pinbottom's and msgtools' commands, in this order
		welcome,
		// message hooks run in this order: tickets (transcripts), then pinbottom; reaction
		// hooks: tickets, then quickrank
		pinbottom,
		msgtools,
		quickrank(),
		// picture tests for a testing bot (owners only), never for users
		...(env.pictureTests ? [pictureTests(core, rest)] : []),
	];
}
