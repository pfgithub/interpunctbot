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
			summary:
				"Show world records, runs and rules for one speedrun.com game.",
			body: `{Title|Speedrun}
{Interpunct} shows records and rules for one game on {Link|https://www.speedrun.com|speedrun.com}. An admin picks the game and a default category; then anyone can look up the world record, a place on the leaderboard, a runner's best time, or the rules.

{Heading|Set it up}
1. Find your game on speedrun.com and copy the address of its page, like https://www.speedrun.com/celeste.
2. Use {Command|speedrun set} with that address and the category to show by default, like {Code|speedrun set https://www.speedrun.com/celeste Any%}.
3. Try it with {Command|wr}.

Category names don't depend on case, and the % at the end is optional: {Code|any}, {Code|Any%} and {Code|ANY%} are the same category. Only full-game categories work; level categories don't.

{CmdSummary|speedrun set}
{CmdSummary|wr}
{CmdSummary|leaderboard}
{CmdSummary|pb}
{CmdSummary|speedrun rules}
{CmdSummary|speedrun disable}

{Heading|Common problems}
- "No games found for the abbreviation …": give the game's page address without anything after the game's name (no / or ? at the end), or just the short name from the address, like {Code|celeste}.
- "The category … is not on the selected game": the reply lists the categories you can use.
- Records show as plain text: {Interpunct} needs the Embed Links permission in the channel to show them as embeds.`,
		},
	],
};
