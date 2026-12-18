// The website's HTML pieces: markers for placeholders and mentions that survive rendering,
// escaping, command references with both forms, and Discord-style example messages.

import {
	longestLeadingWords,
	type DocsRegistry,
} from "../framework/docs/registry";
import { slashParts, type SlashForm } from "../framework/docs/slash-forms";
import type { DocsEmoji } from "../framework/docs/text";
import { nullProto } from "../../lib/safekeys";
import type { Catalog } from "../framework/i18n";
import { plainOf } from "../framework";
import { peelMarks } from "./record";

// Markers that survive until the end, where they become HTML or plain text: the
// {Required|…} / {Optional|…} argument placeholders, and mention chips.
export const RQ = "\uE002",
	RQ_END = "\uE003",
	OPT = "\uE004",
	OPT_END = "\uE005";
export const MENTION = "\uE006",
	MENTION_END = "\uE007"; // @user, @role, #channel chips

/** Text for one cell of a markdown table: escaped, with its `|` kept from ending the cell. */
export function tableCell(text: string): string {
	return escapeHtml(text).replace(/\|/g, "\\|");
}

export function escapeHtml(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}
/** Every one of these markers, for String.replace. */
const any = (...markers: string[]) => new RegExp(`[${markers.join("")}]`, "g");

/** Markers → HTML: arguments become placeholder pills. */
export const finishText = (t: Catalog, s: string) =>
	s
		.replace(
			any(RQ),
			`<span class="ip-arg" title="${escapeHtml(plainOf(t.framework.site.fillThisIn))}">`,
		)
		.replace(
			any(OPT),
			`<span class="ip-arg ip-optional" title="${escapeHtml(plainOf(t.framework.site.optionalTip))}">`,
		)
		.replace(any(MENTION), `<span class="mention">`)
		.replace(any(RQ_END, OPT_END, MENTION_END), "</span>");
/** Markers → plain text: <required> [optional]. */
export const plainBrackets = (s: string) =>
	s
		.replace(any(RQ), "<")
		.replace(any(RQ_END), ">")
		.replace(any(OPT), "[")
		.replace(any(OPT_END), "]")
		.replace(any(MENTION, MENTION_END), "");
/** Text with markers → HTML. */
const argHtml = (t: Catalog, s: string) => finishText(t, escapeHtml(s));

/** Docs path ("/help/fun/eval") → site URL ("/help/fun/eval/"). */
export function siteUrl(docsPath: string): string {
	if (docsPath === "/index") return "/";
	return docsPath + "/";
}

/** The website's text splits its arguments at its placeholder markers too. */
const SITE_TOKENS = new RegExp(
	`${RQ}[^${RQ_END}]*${RQ_END}|${OPT}[^${OPT_END}]*${OPT_END}|\\[[^\\]]*\\]|\\S+`,
	"g",
);

/** `ip!`-form command text (no prefix, with markers) → its slash form, if the command has one. */
function siteSlashParts(
	docs: DocsRegistry,
	textCommand: string,
): SlashForm | undefined {
	return slashParts(docs, textCommand, {
		tokens: SITE_TOKENS,
		name: (words) => plainBrackets(words).toLowerCase(),
		optionValue: (argument) => argument.replace(/^\[(.*)\]$/, "$1"),
	});
}

/**
 * A command reference, linked to the command's page (or `href`). A command with both forms
 * has both in the page, and the slash/text toggle (public/syntax.js + CSS) shows one; a
 * command with one form shows that one. Arguments are placeholder pills; slash options are
 * shown as option chips, like Discord's command bar.
 */
export function commandHtml(
	docs: DocsRegistry,
	marked: string,
	href?: string,
): string {
	// what the string review's recording marks goes around both forms (./record.ts)
	const { open, text: textCommand, close } = peelMarks(marked);
	const cmd = longestLeadingWords(textCommand, (words) =>
		docs.command(plainBrackets(words).toLowerCase()),
	)?.found;
	const text = "ip!" + argHtml(docs.t, textCommand.trim());
	const slashForm = siteSlashParts(docs, textCommand);
	const slash =
		slashForm &&
		`${escapeHtml(slashForm.command)}${slashForm.args
			.map(
				(a) =>
					" " +
					(a.name
						? `<span class="ip-opt"><span class="ip-opt-name">${escapeHtml(a.name)}</span>${argHtml(docs.t, a.value)}</span>`
						: argHtml(docs.t, a.value)),
			)
			.join("")}`;
	const inner =
		slash === undefined
			? text
			: cmd && !cmd.textNames.length
				? slash
				: `<span class="ip-form-slash">${slash}</span><span class="ip-form-text">${text}</span>`;
	const code = `<code class="ip-cmd">${open}${inner}${close}</code>`;
	const to = href ?? cmd?.page?.path;
	return to ? `<a href="${escapeHtml(siteUrl(to))}">${code}</a>` : code;
}

/** What {Emoji|name} shows on the website: sub10, a server's own emoji, by its name. */
export const EMOJI: Record<DocsEmoji, string> = nullProto({
	success: "✅",
	failure: "❌",
	warning: "⚠️",
	sub10: ":sub10:",
});
