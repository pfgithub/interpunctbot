// What the speedrun commands show, as components v2 layouts (they need no Embed Links): a
// run's card, a leaderboard's top runs and a category's rules. A run's card has Leaderboard
// and Rules buttons, which answer whoever presses them privately (routes.ts).

import {
	button,
	container,
	escapeMarkdown,
	layout,
	raw,
	row,
	section,
	textBlock,
	thumbnail,
	type Button,
	type Layout,
} from "../../framework";
import { speedrunTimeFormat } from "../../../lib/duration-format";
import { ordinal, truncate } from "../../../lib/text";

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

/** A runner as a line shows them: linked name, then their flag. */
function runnerText(r: Runner | undefined): string {
	if (!r) return "an unknown runner";
	const name = r.url
		? `[${escapeMarkdown(r.name)}](${r.url})`
		: escapeMarkdown(r.name);
	const f = r.country ? flag(r.country) : "";
	return f ? `${name} ${f}` : name;
}

export function runCard(card: RunCard, buttons: Button<never>[]): Layout {
	const head = [
		`-# ${ordinal(card.place)} place · [${escapeMarkdown(card.category.name)}](${card.category.url})`,
		`## [${escapeMarkdown(speedrunTimeFormat(card.seconds))}](${card.url})`,
		`by ${runnerText(card.runner)}`,
	];
	const comment = card.comment?.trim();
	return layout([
		container({ accent: PLACE_ACCENT[card.place - 1] }, [
			card.trophy
				? section(
						head.map((line) => raw(line)),
						thumbnail(card.trophy, {
							description: `${ordinal(card.place)} place trophy`,
						}),
					)
				: textBlock(raw(head.join("\n"))),
			...(comment
				? [textBlock(raw(quoted(escapeMarkdown(comment))))]
				: []),
			row(...buttons),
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
	category: { name: string; url: string },
	runs: ListedRun[],
	total: number,
): Layout {
	const lines = runs.map(
		(r) =>
			`${r.place}. [${escapeMarkdown(speedrunTimeFormat(r.seconds))}](${r.url}) ${runnerText(r.runner)}`,
	);
	const more =
		total > runs.length ? `\n-# and ${total - runs.length} more` : "";
	return layout([
		container({}, [
			textBlock(
				raw(
					`## 🏆 ${escapeMarkdown(category.name)}\n${lines.join("\n") || "-# No runs yet."}${more}`,
				),
			),
			row(
				button({
					label: "All runs on speedrun.com",
					url: category.url,
				}),
			),
		]),
	]);
}

export function rulesCard(category: {
	name: string;
	url: string;
	rules: string;
}): Layout {
	const rules = category.rules.trim()
		? escapeMarkdown(truncate(category.rules.trim(), MAX_RULES))
		: "-# This category has no rules written on speedrun.com.";
	return layout([
		container({}, [
			textBlock(
				raw(`## 📜 ${escapeMarkdown(category.name)} rules\n${rules}`),
			),
			row(button({ label: "Rules on speedrun.com", url: category.url })),
		]),
	]);
}
