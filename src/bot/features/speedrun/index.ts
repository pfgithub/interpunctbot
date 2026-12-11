// Speedrun: records and rules from speedrun.com for the server's game.

import type { Feature } from "../../framework";
import { speedrunCommands } from "./commands";

export const speedrun: Feature = {
	name: "speedrun",
	commands: speedrunCommands,
	docsPages: [
		{
			path: "/help/speedrun",
			title: "Speedrun",
			summary: "speedrun.com integrations",
			body: `{Title|Speedrun}

{Interpunct} has support for showing rules and times from {Link|https://speedrun.com}.

{CmdSummary|speedrun set}
{CmdSummary|speedrun disable}
{CmdSummary|wr}
{CmdSummary|pb}
{CmdSummary|leaderboard}
{CmdSummary|speedrun rules}`,
		},
	],
};
