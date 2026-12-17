// Quote lists: a custom command that replies with a quote from a paste on pastebin.com,
// downloaded each time it's used. Quotes are separated by blank lines (`single`: by line);
// a quote ending in " - name" credits it.

import {
	container,
	defer,
	fail,
	inlineCode,
	layout,
	reply,
	textBlock,
	joinText,
	treeText,
	userMarkdown,
	type Ctx,
	type Plain,
	type Response,
	type Text,
} from "../../framework";
import { listName as named } from "./texts";
import { logger } from "../../../observability/log";
import { plainOf } from "../../framework";

const log = logger("custom commands");

/** A paste's id on pastebin.com: eight letters or digits. */
const PASTE_ID = /^[A-Za-z0-9]{8}$/;

/**
 * The message for no quote with the words: `markdown` (as the quote's message is made), with
 * the catalog's "No results for …" kept as its part, for the string review. It is the one
 * line `*No results for …*` then `footer`, unless the words make it split as a quote does.
 */
function noResultsText(
	noResults: Plain,
	footer: string,
	markdown: string,
): Text {
	const parts = joinText(
		// the quote's emphasis and the footer, as the quote's message has them
		[
			userMarkdown("*"),
			treeText(noResults.node),
			userMarkdown(`*\n${footer}`),
		],
		"",
	);
	return treeText({ k: "rendered", node: parts.node, s: markdown });
}

/**
 * The paste's id from a pastebin.com link (`pastebin.com/<id>` or `/raw/<id>`, with or
 * without https:// and Discord's <>), or a bare id; undefined for anything else.
 */
export function pasteIdOf(typed: string): string | undefined {
	const text = typed.trim().replace(/^<(.*)>$/, "$1");
	if (PASTE_ID.test(text)) return text;
	const url = URL.parse(
		/^https?:\/\//i.test(text) ? text : "https://" + text,
	);
	if (
		url?.hostname !== "pastebin.com" &&
		url?.hostname !== "www.pastebin.com"
	)
		return undefined;
	const id = /^\/(?:raw\/)?([^/]+)\/?$/.exec(url.pathname)?.[1];
	return id !== undefined && PASTE_ID.test(id) ? id : undefined;
}

/** How long a `quickread` reply stays. */
const QUICKREAD_MS = 1000;

/**
 * `*`, `_`, `` ` ``, `~` and `\` escaped once, whatever the paste already escaped, so a
 * quote shows as typed. Other markdown (links, headings, lists) is left as written.
 */
function escapeEmphasisOnce(text: string) {
	const unescaped = text.replace(/\\(\*|_|`|~|\\)/g, "$1");
	return unescaped.replace(/(\*|_|`|~|\\)/g, "\\$1");
}

/**
 * The words after the list's name: `single` first splits the paste by line, `quickread`
 * anywhere deletes the reply after a second, a number last picks that quote, and the
 * other words must all be in it (in any case).
 */
function parseQuery(argText: string) {
	let words = argText.split(" ");
	const single = words[0] === "single";
	if (single) words.shift();
	const quickread = words.includes("quickread");
	if (quickread) words = words.filter((w) => w !== "quickread");
	let number: number | undefined;
	// the last word exists when words isn't empty
	if (words.length > 0 && /^\d+$/.exec(words[words.length - 1]!))
		number = parseInt(words.pop()!, 10);
	const search = words.join(" ").toLowerCase().split(" ");
	return { single, quickread, number, search };
}

/** How long a paste may take to download before the list says pastebin is down. */
const PASTEBIN_TIMEOUT_MS = 10_000;

export function runQuoteList(
	ctx: Ctx,
	listName: string,
	pasteId: string,
	argText: string,
	typed: string,
): Response {
	if (!pasteId)
		return fail(ctx.t.customCommands.quotes.noPaste(named(listName)));
	const query = parseQuery(argText);
	// typing while the paste downloads
	return defer("public", async () => {
		let res: globalThis.Response;
		try {
			res = await fetch(
				"https://pastebin.com/raw/" + encodeURIComponent(pasteId),
				{ signal: AbortSignal.timeout(PASTEBIN_TIMEOUT_MS) },
			);
		} catch (e) {
			// pastebin is down, slow or unreachable: theirs to fix, not ours
			log.warn("pastebin unreachable", { err: e });
			return fail(
				ctx.t.customCommands.quotes.pastebinDown(named(listName)),
			);
		}
		// a paste that was deleted or made private: pastebin's error page isn't a quote
		if (!res.ok)
			return fail(
				ctx.t.customCommands.quotes.pasteGone(named(listName), pasteId),
			);
		let quotes = escapeEmphasisOnce(await res.text())
			.replaceAll("\r", "")
			.split(query.single ? "\n" : /\n{2,}/)
			// a quote has a letter, in any alphabet: a line of dashes or a number isn't one
			.filter((q) => /\p{L}/u.test(q))
			.filter((q) =>
				query.search.every((w) => q.toLowerCase().includes(w)),
			);
		// none has the words: "No results for …" is the quote
		const noResults =
			quotes.length < 1
				? ctx.t.customCommands.quotes.noResults(query.search.join(" "))
				: undefined;
		if (noResults) quotes = [plainOf(noResults)];

		const index = Math.min(
			Math.max(
				query.number === undefined
					? Math.floor(ctx.random() * quotes.length)
					: query.number - 1,
				0,
			),
			quotes.length - 1,
		);
		// quotes isn't empty and index is clamped into it; split returns at least one part
		const [quote = "", author] = quotes[index]!.split(" - ");
		const position = `${index + 1}/${quotes.length}`;
		const deleteAfterMs = query.quickread ? QUICKREAD_MS : undefined;

		// the paste's own markdown, with its number and how it's typed
		const footer = `-# ${position} · ${inlineCode(typed)}`;
		const markdown = `${quote
			.split("\n")
			.map((l) => (l.trim() ? `*${l}*` : l))
			.join("\n")}\n${author ? `— ${author}\n` : ""}${footer}`;
		// the quote as the list's own message: no "@member," before it
		return reply(
			layout([
				container({}, [
					textBlock(
						noResults
							? noResultsText(noResults, footer, markdown)
							: userMarkdown(markdown),
					),
				]),
			]),
			{ deleteAfterMs, asIs: true },
		);
	});
}
