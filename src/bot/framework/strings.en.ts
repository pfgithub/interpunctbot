// The framework's text in English: its replies, errors and labels, and how numbers,
// lists and times are written (`format`, which every area uses).

import {
	durationFormat,
	speedrunTimeFormat,
	uptimeFormat,
} from "../../lib/duration-format";
import { humanList, ordinal } from "../../lib/text";
import { defineCatalog, md, plain, pluralsOf, type Plain } from "./i18n";
import type { Text } from "./markup";

const plural = pluralsOf("en");

export const en = defineCatalog({
	/**
	 * The docs' own words: help pages, usage errors. Their values are docs markup or
	 * Discord markdown, put in as they are.
	 */
	docs: {
		/** a usage line, in an answer or on a help page */
		usage: (usage: string): Plain => plain`Usage: ${usage}`,
		/** a help page's list of what a command needs */
		permissions: (needs: string): Plain => plain`Permissions: ${needs}`,
		/** a usage error's example: the command typed, in a code span */
		forExample: (typed: string): Plain => plain`For example: \`${typed}\``,
		/** the link to a command's help page under a usage error */
		helpLink: (name: string, url: string): Plain =>
			plain`[Help: ${name}](<${url}>)`,
		/** a command's usage as its error answer, with a link to its page */
		usageWithLink: (usage: string, link: string): Plain =>
			plain`Usage: ${usage} (${link})`,
		/** a usage error whose arguments parsed but left words over */
		extraArguments: "There's more after the last option than I can use.",
		/** an error page's heading (docs markup) */
		errorTitle: "{Title|Error}",
		/** under an error page: its main page (docs markup) */
		moreInfo: (path: string): Plain =>
			plain`More info: {LinkSummary|${path}}`,
		/** under an error answer quoted from a docs page */
		moreInfoQuote: (link: string): Plain => plain`> More Info: ${link}`,
	},
	/** what an old command name answers (notices.ts) */
	notices: {
		/** "`what` in one place now: /cmd`after`" */
		inOnePlace: (what: Text, call: Text, after: Text) =>
			md`${what} in one place now: ${call}${after}`,
		/** a command a redesign replaced; `old` is the name as typed, in code style */
		moved: (old: Text, now: Text) => md`${old} has a new home. ${now}`,
		/** a command whose feature is gone */
		retired: (old: Text, instead: Text) =>
			md`${old} isn't a command anymore. ${instead}`,
	},
	/** the button at the top of a settings area's page that goes back to /settings */
	allSettings: "‹ All settings",
	format: {
		/** the plural chooser: plural(n, { one: …, other: … }) */
		plural,
		/** 1,000 */
		number: (n: number): Plain => plain`${n.toLocaleString("en-US")}`,
		/** "1 hour, 1 minute, 1 second": the largest three units */
		duration: (ms: number): Plain => plain`${durationFormat(ms)}`,
		/** a speedrun.com run time in seconds: "1h:02m:03.250s" */
		runTime: (seconds: number): Plain =>
			plain`${speedrunTimeFormat(seconds)}`,
		/** the bot's uptime: "2 days, 3h:04m:5.000s" */
		uptime: (ms: number): Plain => plain`${uptimeFormat(ms)}`,
		/** "a", "a and b", "a, b, and c" ("or": "a, b, or c"); `empty` for none */
		list: (
			items: readonly string[],
			joiner: "and" | "or",
			empty = "",
		): Plain => plain`${humanList(items, joiner, empty)}`,
		/** 1st, 2nd, 3rd, 4th */
		ordinal: (n: number): Plain => plain`${ordinal(n)}`,
		/**
		 * An audit log entry's reason: what was done and by whom ("Set by Alice (123)").
		 * The audit log shows text as it is, so a mention would show as `<@123>`.
		 */
		auditReason: (
			done: string,
			by: { id: string; name?: string },
		): Plain =>
			by.name
				? plain`${done} by ${by.name} (${by.id})`
				: plain`${done} by ${by.id}`,
	},
});
