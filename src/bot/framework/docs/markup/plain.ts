// Docs markup → plain text, for places that show no Markdown: slash command and option
// descriptions, and examples in a code span.

import { MAX_SLASH_DESCRIPTION } from "../../limits";
import type { DocsRegistry } from "../registry";
import { slashFormText } from "../slash-forms";
import { slashPathWords } from "../../slash-mentions";
import { renderMarkup, type MarkupArg } from "./parse";
import { callRenderer, type Renderers } from "./functions";
import { plainOf } from "../../i18n";

/** Every argument's text, one after the other. */
const joined = (args: MarkupArg[]) => args.map((x) => x.raw).join(" ");

/**
 * Plain text. `command` formats a `{Command|…}` reference, e.g. as the slash form when
 * there is one.
 */
export function markupToPlain(
	docs: DocsRegistry,
	markup: string,
	command: (textCommand: string) => string,
): string {
	const a = (args: MarkupArg[], i: number) => args[i]?.raw ?? "";
	const plain: Renderers = {
		Command: (args) => command(a(args, 0)),
		CmdSummary: (args) => command(a(args, 0)),
		SlashMention: (args) =>
			"/" + (slashPathWords(a(args, 0))?.join(" ") ?? a(args, 0)),
		Interpunct: () => "inter·punct",
		Optional: (args) => "[" + a(args, 0) + "]",
		Required: (args) => "<" + a(args, 0) + ">",
		Link: (args) => (args[1] ? a(args, 1) : a(args, 0)),
		LinkDocs: (args) =>
			docs.page(a(args, 0))?.summaries.title ?? a(args, 0),
		LinkSummary: (args) =>
			docs.page(a(args, 0))?.summaries.title ?? a(args, 0),
		List: (args) => args.map((x) => x.raw).join("; "),
		Emoji: () => "",
		Nothing: () => "",
		Duration: () => plainOf(docs.t.framework.render.durationPlain),
		Atmention: (args) => "@" + a(args, 0),
		Role: (args) => "@" + a(args, 0),
		Channel: (args) => "#" + a(args, 0),
		Title: joined,
		Heading: (args) => a(args, 0),
		Bold: joined,
		Code: joined,
		Blockquote: joined,
		Screenshot: joined,
		ExampleUserMessage: joined,
	};
	const res = renderMarkup(markup, {
		text: (raw) => raw,
		call: (fn, args) => callRenderer(plain, fn, args, joined),
	});
	return res.raw.replace(/\s+/g, " ").trim();
}

/** Docs markup as plain text, commands in their slash form where they have one. */
export function plainText(docs: DocsRegistry, markup: string): string {
	return markupToPlain(
		docs,
		markup,
		(cmd) => slashFormText(docs, cmd) ?? "ip!" + cmd,
	);
}

/**
 * A docs description as plain text for Discord's slash UI, which shows no Markdown: cut to
 * its first sentence when it's longer than a description may be.
 */
export function slashPlainText(docs: DocsRegistry, markup: string): string {
	const text = plainText(docs, markup);
	const sentence = /^.+?[.!?](?=\s)/.exec(text)?.[0];
	if (
		text.length > MAX_SLASH_DESCRIPTION &&
		sentence &&
		sentence.length <= MAX_SLASH_DESCRIPTION
	)
		return sentence;
	return text;
}
