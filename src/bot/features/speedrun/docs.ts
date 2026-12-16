// The speedrun topic page (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/speedrun",
		panel: "speedrun",
		title: "Speedrun",
		summary:
			"Show world records, runs and rules for one speedrun.com game.",
		short: `{Title|Speedrun}
{Interpunct} shows records and rules for one game on {Link|https://www.speedrun.com|speedrun.com}. An admin picks the game and a default category; then anyone can look up the world record, the leaderboard, a runner's best time, or the rules.

{Heading|Set it up}
1. Find your game on speedrun.com and copy the address of its page, like https://www.speedrun.com/celeste.
2. Open {Command|speedrun} (also in {Command|settings}), press Choose a game, and paste the address.
3. Pick the category members see first in the Default category menu.
4. Try it with {Command|wr}.

{Heading|Look up records}
- {Command|wr} shows the world record. Press Leaderboard on it for the top 10 runs, or Rules for the category's rules; only you see those.
- The slash form suggests the game's categories as you type. Category names don't depend on case, and the % at the end is optional. Only full-game categories work; level categories don't.

{CmdSummary|speedrun}
{CmdSummary|wr}
{CmdSummary|leaderboard}
{CmdSummary|pb}

{Heading|Common problems}
- "speedrun.com has no game called …" → Give the game's page address, or only the short name from the address, like {Code|celeste}.
- "The game has no category called …" → Use one of the categories that the reply lists.`,
	}),
];
