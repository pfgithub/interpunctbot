// Quote lists: a custom command that replies with a quote from a paste on pastebin.com,
// downloaded each time it's used. Quotes are separated by blank lines (`single`: by line);
// a quote ending in " - name" credits it.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	defer,
	embed,
	fail,
	raw,
	reply,
	type Ctx,
	type Response,
} from "../../framework";
import { listTexts } from "./texts";

/** Escapes the markdown characters of the paste (after undoing any escapes already in it). */
function escapeMarkdown(text: string) {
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

export function runQuoteList(
	ctx: Ctx,
	listName: string,
	pastebinId: string,
	argText: string,
): Response {
	if (!pastebinId)
		return fail(raw(listTexts.listExistsButNotReally(listName)));
	const query = parseQuery(argText);
	// typing while the paste downloads
	return defer("public", async () => {
		const paste = await (
			await fetch(
				"https://pastebin.com/raw/" + encodeURIComponent(pastebinId),
			)
		).text();
		let quotes = escapeMarkdown(paste)
			.split("\r")
			.join("")
			.split(query.single ? "\n" : /\n{2,}/)
			.filter((q) => /[A-Za-z]/.exec(q))
			.filter((q) =>
				query.search.every((w) => q.toLowerCase().includes(w)),
			);
		if (quotes.length < 1)
			quotes = [listTexts.nothingFoundForSearch(query.search)];

		const index = Math.min(
			Math.max(
				query.number === undefined
					? Math.floor(Math.random() * quotes.length)
					: query.number - 1,
				0,
			),
			quotes.length - 1,
		);
		// quotes isn't empty and index is clamped into it; split returns at least one part
		const [quote = "", author] = quotes[index]!.split(" - ");
		const position = `${index + 1}/${quotes.length}`;
		const deleteAfter = query.quickread ? 1000 : undefined;

		const perms = ctx.guilds.botPermissionsFor(ctx.channelId);
		if (perms === undefined || (perms & P.EmbedLinks) === P.EmbedLinks)
			return reply(
				{
					text: raw("​"),
					embeds: [
						embed({
							description: raw(`*${quote}*`),
							...(author ? { author } : { title: raw("Quote") }),
							footer: position,
							color: 3092790,
						}),
					],
				},
				{ deleteAfter },
			);
		return reply(
			raw(
				`${author || "Quote"}\n${quote
					.split("\n")
					.map((l) => `> *${l}*`)
					.join("\n")}\n${position}`,
			),
			{ deleteAfter },
		);
	});
}
