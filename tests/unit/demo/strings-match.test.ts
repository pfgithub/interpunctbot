// demo/ui/strings-match.ts: finding the bot's strings in the text the review page shows.
import { expect, test } from "vitest";
import {
	findPieces,
	GAP,
	stringIndex,
	visiblePieces,
} from "../../../demo/ui/strings-match.ts";
import type { StringsState } from "../../../demo/socket-messages.ts";

test("markdown, mentions and values come out of a string's pieces", () => {
	expect(
		visiblePieces(
			"**Staff**\n-# Pinged when <@&{}> writes. See [the guide](<https://x.y>) or `/help`.",
		),
	).toEqual(["Staff", "Pinged when", "writes. See the guide or /help."]);
	expect(visiblePieces("Slowmode for <#{}> {}.")).toEqual([
		"Slowmode for",
		".",
	]);
});

function index(texts: string[]) {
	const st: StringsState = {
		strings: texts.map((text, i) => ({
			id: String(i),
			text,
			status: "waiting",
			places: [],
		})),
		waiting: texts.length,
		edited: 0,
		build: "built",
	};
	return stringIndex(st);
}

const found = (
	text: string,
	idx: ReturnType<typeof index>,
	blocks: string[] = [],
) =>
	findPieces(text, idx, new Set(blocks)).map((p) => [
		text.slice(p.start, p.end),
		p.ids,
	]);

test("long pieces are found anywhere as whole words, longest first", () => {
	const idx = index([
		"Pinged when the member first writes.",
		"the member first",
	]);
	expect(
		found(`${GAP}Pinged when the member first writes.${GAP}`, idx),
	).toEqual([["Pinged when the member first writes.", ["0"]]]);
	expect(found("Xthe member first", idx)).toEqual([]);
});

test("a short string is found only where it is a whole element's text", () => {
	const idx = index(["Cancel", "every message"]);
	const text = `A copy of every message${GAP}Cancel`;
	expect(found(text, idx)).toEqual([]);
	expect(found(text, idx, ["24:30"])).toEqual([["Cancel", ["0"]]]);
});

test("where two elements' texts meet is a word's edge", () => {
	const idx = index(["Set up tickets: a panel of every ticket setting."]);
	const text = "/ticketSet up tickets: a panel of every ticket setting.";
	expect(found(text, idx)).toEqual([]);
	expect(
		findPieces(text, idx, new Set(), new Set([0, 7, text.length])).length,
	).toBe(1);
});
