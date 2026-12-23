// What the speedrun commands show, as components v2 layouts (they need no Embed Links): a
// run's card, a leaderboard's top runs and a category's rules. A run's card has Leaderboard
// and Rules buttons, which answer whoever presses them privately (routes.ts).

import {
	button,
	container,
	escapeMarkdown,
	joinText,
	layout,
	row,
	section,
	textBlock,
	thumbnail,
	userMarkdown,
	userText,
	type Button,
	type Catalog,
	type Layout,
	type Select,
	type Text,
} from "../../framework";
import { truncate } from "../../../lib/text";

/** The most of a category's rules a message shows (escaping can double it); the rest is on speedrun.com. */
const MAX_RULES = 1900;

/** The color of speedrun.com's trophies, as the cards' accent: gold, silver, bronze. */
const PLACE_ACCENT = [0xd4af37, 0xc0c0c0, 0xcd7f32];

/** Who ran a run, as its card shows them. */
export type Runner = { name: string; url?: string; country?: string };

/** A run as a card shows it. */
export type RunCard = {
	place: number;
	seconds: number;
	url: string;
	runner?: Runner;
	category: { name: string; url: string };
	comment: string | null;
	/** the game's trophy picture for this place */
	trophy?: string;
};

/** A flag emoji from a two-letter country code ("ca" → 🇨🇦); speedrun.com's subdivision codes ("us/ca") use the country. */
function flag(code: string): string {
	const country = code.split("/")[0]!.toUpperCase(); // split gives at least one part
	if (!/^[A-Z]{2}$/.test(country)) return "";
	return String.fromCodePoint(
		...[...country].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
	);
}

/** A speedrun.com address, as it is, for a link. */
const address = (url: string) => userMarkdown(url);

/** A runner as a line shows them: linked name, then their flag. */
function runnerText(t: Catalog, r: Runner | undefined): Text {
	if (!r) return t.speedrun.cards.unknownRunner;
	const name = r.url
		? t.speedrun.cards.link(r.name, address(r.url))
		: userText(r.name);
	const f = r.country ? flag(r.country) : "";
	return f ? t.speedrun.cards.withFlag(name, f) : name;
}

/** A run's time, linked to the run. */
const timeLink = (t: Catalog, seconds: number, url: string) =>
	t.speedrun.cards.link(t.framework.format.runTime(seconds), address(url));

/** A run's card: `buttons` in a row, then `menu` (a world record's other categories). */
export function runCard(
	t: Catalog,
	card: RunCard,
	buttons: Button<never>[],
	menu?: Select<never>,
): Layout {
	const c = t.speedrun.cards;
	const ordinal = t.framework.format.ordinal(card.place);
	const head = [
		c.place(
			ordinal,
			c.link(card.category.name, address(card.category.url)),
		),
		c.time(timeLink(t, card.seconds, card.url)),
		c.by(runnerText(t, card.runner)),
	];
	const comment = card.comment?.trim();
	return layout([
		container({ accent: PLACE_ACCENT[card.place - 1] }, [
			card.trophy
				? section(
						head,
						thumbnail(card.trophy, {
							description: c.trophy(ordinal),
						}),
					)
				: textBlock(joinText(head, "\n")),
			...(comment
				? [
						// the runner's comment, escaped, as a quote
						textBlock(
							userMarkdown(quoted(escapeMarkdown(comment))),
						),
					]
				: []),
			row(...buttons),
			...(menu ? [row(menu)] : []),
		]),
	]);
}

/** Each line of the text as a quote. */
const quoted = (text: string) =>
	text
		.split("\n")
		.map((l) => "> " + l)
		.join("\n");

/** A run on a leaderboard's list. */
export type ListedRun = {
	place: number;
	seconds: number;
	url: string;
	runner?: Runner;
};

export function boardList(
	t: Catalog,
	category: { name: string; url: string },
	runs: ListedRun[],
	total: number,
): Layout {
	const c = t.speedrun.cards;
	const lines = runs.map((r) =>
		c.listed(
			r.place,
			timeLink(t, r.seconds, r.url),
			runnerText(t, r.runner),
		),
	);
	const list = lines.length ? joinText(lines, "\n") : c.noRuns;
	const shown =
		total > runs.length
			? joinText([list, c.andMore(total - runs.length)], "\n")
			: list;
	return layout([
		container({}, [
			textBlock(c.board(category.name, shown)),
			row(
				button({
					label: c.allRuns,
					url: category.url,
				}),
			),
		]),
	]);
}

export function rulesCard(
	t: Catalog,
	category: {
		name: string;
		url: string;
		rules: string;
	},
): Layout {
	const c = t.speedrun.cards;
	const rules = category.rules.trim()
		? userText(truncate(category.rules.trim(), MAX_RULES))
		: c.noRules;
	return layout([
		container({}, [
			textBlock(c.rules(category.name, rules)),
			row(button({ label: c.rulesLink, url: category.url })),
		]),
	]);
}
