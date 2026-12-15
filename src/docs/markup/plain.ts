// Docs markup → plain text, for places that show no Markdown: slash command and option
// descriptions, and examples in a code span.

import { permissionText } from "../slash-forms";
import type { DocsRegistry } from "../registry";
import { slashPathWords } from "../../bot/slash-mentions";
import { renderMarkup, type MarkupArg } from "./parse";
import type { Renderers } from "./functions";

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
		Perm: (args) => permissionText(a(args, 0), a(args, 1)),
		Emoji: () => "",
		Nothing: () => "",
		Duration: () => "duration, e.g. 10h 5min",
		Atmention: (args) => "@" + a(args, 0),
		Role: (args) => "@" + a(args, 0),
		Channel: (args) => "#" + a(args, 0),
		Title: joined,
		Heading: joined,
		Bold: joined,
		Code: joined,
		Blockquote: joined,
		Screenshot: joined,
		ExampleUserMessage: joined,
		ExampleUserMessageNoPfx: joined,
		ExampleBotMessage: joined,
	};
	const res = renderMarkup(markup, {
		text: (raw) => raw,
		call: (fn, args) =>
			Object.hasOwn(plain, fn)
				? plain[fn as keyof Renderers](args)
				: joined(args),
	});
	return res.raw.replace(/\s+/g, " ").trim();
}

/** A docs description as plain text for Discord's slash UI, which shows no Markdown. */
export function slashPlainText(docs: DocsRegistry, markup: string): string {
	const text = markupToPlain(docs, markup, (cmd) => {
		const slash = docs.slashCommandNamed(cmd.toLowerCase())?.slashPath;
		return slash ? "/" + slash.join(" ") : "ip!" + cmd;
	});
	// too long for Discord's 100 characters: the first sentence is the summary
	const sentence = /^.+?[.!?](?=\s)/.exec(text)?.[0];
	if (text.length > 100 && sentence && sentence.length <= 100)
		return sentence;
	return text;
}
