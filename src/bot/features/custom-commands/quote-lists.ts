// Quote lists: a custom command that replies with a quote from a paste on pastebin.com,
// downloaded each time it's used. Quotes are separated by blank lines (`single`: by line);
// a quote ending in " - name" credits it.

import {
	code,
	container,
	defer,
	fail,
	layout,
	reply,
	textBlock,
	joinText,
	userMarkdown,
	userPlain,
	type Ctx,
	type Response,
	type Text,
} from "../../framework";
import { listName as named } from "./texts";
import { logger } from "../../../observability/log";

const log = logger("custom commands");

/** A paste's id on pastebin.com: eight letters or digits. */
const PASTE_ID = /^[A-Za-z0-9]{8}$/;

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
		const quotes = escapeEmphasisOnce(await res.text())
			.replaceAll("\r", "")
			.split(query.single ? "\n" : /\n{2,}/)
			// a quote has a letter, in any alphabet: a line of dashes or a number isn't one
			.filter((q) => /\p{L}/u.test(q))
			.filter((q) =>
				query.search.every((w) => q.toLowerCase().includes(w)),
			);
		const q = ctx.t.customCommands.quotes;
		const how = code(typed);
		let text: Text;
		if (!quotes.length) {
			// none has the words: no number to show
			text = q.noResults(userPlain(query.search.join(" ")), how);
		} else {
			const index = Math.min(
				Math.max(
					query.number === undefined
						? Math.floor(ctx.random() * quotes.length)
						: query.number - 1,
					0,
				),
				quotes.length - 1,
			);
			// index is clamped into quotes; split returns at least one part
			const [quote = "", author] = quotes[index]!.split(" - ");
			// the paste's own markdown, each line in the catalog's emphasis
			const lines = quote
				.split("\n")
				.map((l) =>
					l.trim() ? q.line(userMarkdown(l)) : userMarkdown(l),
				);
			text = q.quote(
				joinText(lines, "\n"),
				author ? userMarkdown(author) : undefined,
				index + 1,
				quotes.length,
				how,
			);
		}
		const deleteAfterMs = query.quickread ? QUICKREAD_MS : undefined;
		// the quote as the list's own message: no "@member," before it
		return reply(layout([container({}, [textBlock(text)])]), {
			deleteAfterMs,
			asIs: true,
		});
	});
}
