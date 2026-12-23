// The speedrun feature's text in English (plans/framework.md, "Text and locales").

import { defineCatalog, md, plain, type Plain } from "../../framework/i18n";
import type { Text } from "../../framework/markup";

export const en = defineCatalog({
	/** a run's card, a leaderboard's list and a category's rules (render.ts) */
	cards: {
		/** a name linked to its speedrun.com page */
		link: (name: Plain | string, url: Text) => md`[${name}](${url})`,
		/** a runner and their country's flag */
		withFlag: (runner: Text, flag: string) => md`${runner} ${flag}`,
		// prettier-ignore
		unknownRunner: md`an unknown runner`,
		/** a card's first line: the place and the linked category */
		place: (ordinal: Plain | string, category: Text) =>
			md`-# ${ordinal} place · ${category}`,
		/** a card's heading: the run's time, linked to the run */
		time: (time: Text) => md`## ${time}`,
		by: (runner: Text) => md`by ${runner}`,
		trophy: (ordinal: Plain | string): Plain =>
			plain`${ordinal} place trophy`,
		/** a run on a leaderboard's list: its place, time (linked) and runner */
		listed: (place: number, time: Text, runner: Text) =>
			md`${place}. ${time} ${runner}`,
		// prettier-ignore
		noRuns: md`-# No runs yet.`,
		andMore: (n: number) => md`-# and ${n} more`,
		/** a leaderboard's heading and its runs */
		board: (category: string, runs: Text) => md`## 🏆 ${category}\n${runs}`,
		allRuns: "All runs on speedrun.com",
		/** a category's rules under its heading */
		rules: (category: string, rules: Text) =>
			md`## 📜 ${category} rules\n${rules}`,
		// prettier-ignore
		noRules: md`-# This category has no rules written on speedrun.com.`,
		rulesLink: "Rules on speedrun.com",
		leaderboard: "Leaderboard",
		rulesButton: "Rules",
		/** the menu on a world record's card: another category's record */
		otherCategory: "Another category's record",
	},
	/** the /speedrun slash group's description */
	slashGroup:
		"World records, leaderboard places and runners' best times from speedrun.com.",
	/** /speedrun wr, leaderboard and pb */
	commands: {
		categoryArg:
			"A full-game category, like Any% (leave empty for the default category)",
		placeArg:
			"A place on the leaderboard, like 2 (leave empty for the top 10)",
		runnerArg: "The runner's speedrun.com username",
		/** /wr, and /speedrun from when it was the settings panel; `now` is the command now */
		renamed: (now: Text) => md`That's ${now} now.`,
		noGame: (speedrun: Text) =>
			md`This server has no speedrun.com game yet. Someone with Manage Server can choose one in ${speedrun}.`,
		/** a category name the game doesn't have, and the ones it has */
		notACategory: (name: string, categories: readonly string[]) =>
			md`The game has no category called ${name}. Its categories are ${categories.join(", ")}.`,
		noRun: (runner: Text, category: Text) =>
			md`There's no run in ${category} by a runner called ${runner}. Give their speedrun.com username.`,
		nobodyInPlace: (ordinal: Plain | string, category: Text) =>
			md`Nobody is in ${ordinal} place in ${category}.`,
		notAPlace: (example: Text) =>
			md`A place is a whole number from 1, like ${example}.`,
		wr: {
			description:
				"Show the world record in the server's speedrun.com game, with its leaderboard and rules.",
			extendedDescription:
				"Shows the run in first place: time, runner, category and the runner's comment, linked to speedrun.com. Without a category, it uses the server's default category; the slash form suggests the categories as you type. Press Leaderboard for the top runs, or Rules for the category's rules, and pick another category in its menu for that category's record. Only you see those.",
			examples: ["speedrun wr", "speedrun wr chapter 1"],
		},
		leaderboard: {
			description:
				"Show the top runs on the server's speedrun leaderboard, or the run in one place.",
			extendedDescription:
				"Without a place, it lists the top 10 runs. With a place, it shows that run, with its time, runner, category and comment. In text, `2`, `#2` and `2nd` all work. Without a category, it uses the server's default category. {Command|speedrun wr} has the leaderboard too: press Leaderboard on its answer.",
			examples: ["speedrun leaderboard", "speedrun leaderboard 2"],
		},
		pb: {
			description:
				"Show a runner's best time in the server's speedrun game, by their speedrun.com username.",
			extendedDescription:
				"Give the runner's speedrun.com username (not their Discord name); case doesn't matter. Without a category, it uses the server's default category.",
			examples: ["speedrun pb fast", "speedrun pb nobody"],
		},
		/** what the old speedrun set and speedrun disable answer */
		// prettier-ignore
		inThePanel: md`The speedrun.com game is chosen`,
		// prettier-ignore
		inThePanelAfter: md`, with **Choose a game**, the Default category menu and **Turn off**.`,
		/** what the old speedrun rules answers */
		rulesMoved: (wr: Text) =>
			md`A category's rules are under ${wr}. Press **Rules** on its answer.`,
	},
	/** /speedrun-setup's page, in /settings too */
	panel: {
		name: "Speedrun",
		on: "On",
		off: "Off",
		/** under the page's heading */
		intro: (wr: Text) =>
			md`Members look up the world record with ${wr}, and its leaderboard and rules from there. Choose the game from speedrun.com, and the category they see first.`,
		/** the game, linked, and the command that shows its records */
		game: (game: Text, wr: Text) =>
			md`**Game:** ${game}\n-# ${wr} shows its records.`,
		changeGame: "Change game",
		defaultCategory: "Default category",
		// prettier-ignore
		noCategories: md`-# This game has no full-game categories, so there are no records to show.`,
		// prettier-ignore
		noGame: md`-# No game yet, so the speedrun commands are off. Choose one to turn them on.`,
		turnOff: "Turn off",
		/** above the page after Turn off, with Turn back on */
		// prettier-ignore
		turnedOff: md`Speedrun is off. The game and its default category are forgotten.`,
		turnBackOn: "Turn back on",
		chooseGame: "Choose a game",
		/** the Choose a game form */
		formTitle: "Choose a speedrun.com game",
		formLabel: "The game's speedrun.com page",
		formDescription: "Its address, or the short name at its end",
		formPlaceholder: "https://www.speedrun.com/celeste",
		/** on the page: what was last typed in the form, and why it can't be used (notAGame, noSuchGame, noFullGame) */
		tried: (typed: Text, problem: Text | Plain) =>
			md`⚠️ You typed ${typed}. ${problem}\n-# What you typed is in the form when you open it again. Until then, the speedrun commands stay as they were.`,
		notAGame:
			"Give the game's speedrun.com page, like https://www.speedrun.com/celeste, or its short name, like celeste.",
		noSuchGame: (abbreviation: Text) =>
			md`speedrun.com has no game called ${abbreviation}. Check the address. The short name is the part after speedrun.com/.`,
		noFullGame:
			"That game has no full-game categories, so there are no records to show. Choose another game.",
		description:
			"Choose the speedrun.com game for /speedrun and its default category, or turn the commands off.",
		extendedDescription:
			"It's also in {Command|settings}. You need Manage Server.",
	},
	/** the Speedrun topic page (docs text) */
	page: {
		title: "Speedrun",
		summary:
			"Show world records, runs and rules for one speedrun.com game.",
		short: `## Speedrun
{Interpunct} shows records and rules for one game on [speedrun.com](https://www.speedrun.com). An admin picks the game and a default category; then anyone can look up the world record, the leaderboard, a runner's best time, or the rules.

### Set it up
1. Find your game on speedrun.com and copy the address of its page, like https://www.speedrun.com/celeste.
2. Open {Command|speedrun setup} (also in {Command|settings}), press Choose a game, and paste the address.
3. Pick the category members see first in the Default category menu.
4. Try it with {Command|speedrun wr}.

### Look up records
- {Command|speedrun wr} shows the world record. Press Leaderboard on it for the top 10 runs or Rules for the category's rules, or pick another category in its menu. Only you see those.
- The slash form suggests the game's categories as you type. Category names don't depend on case, and the % at the end is optional. Only full-game categories work; level categories don't.

{CmdSummary|speedrun setup}
{CmdSummary|speedrun wr}
{CmdSummary|speedrun leaderboard}
{CmdSummary|speedrun pb}

### Common problems
- "speedrun.com has no game called …" → Give the game's page address, or only the short name from the address, like \`celeste\`.
- "The game has no category called …" → Use one of the categories that the reply lists.`,
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		speedrun: typeof en;
	}
}
