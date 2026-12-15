// The website's HTML pieces: markers for placeholders and mentions that survive rendering,
// escaping, command references with both forms, and Discord-style example messages.

import { docsURLPath, type DocsRegistry } from "../registry";
import { slashParts, type SlashForm } from "../slash-forms";

// Markers that survive until the end, where they become HTML or plain text:
// literal < and > (escaped in HTML), and the {Required|…} / {Optional|…} argument placeholders.
export const LT = "\uE000",
	GT = "\uE001",
	RQ = "\uE002",
	RQ_END = "\uE003",
	OPT = "\uE004",
	OPT_END = "\uE005";
export const MENTION = "\uE006",
	MENTION_END = "\uE007"; // @user, @role, #channel chips

export function escapeHtml(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}
/** Markers → HTML: arguments become placeholder pills. */
export const finishText = (s: string) =>
	s
		.replace(/\uE000/g, "&lt;")
		.replace(/\uE001/g, "&gt;")
		.replace(/\uE002/g, `<span class="ip-arg" title="fill this in">`)
		.replace(
			/\uE004/g,
			`<span class="ip-arg ip-optional" title="optional">`,
		)
		.replace(/\uE006/g, `<span class="mention">`)
		.replace(/[\uE003\uE005\uE007]/g, "</span>");
/** Markers → plain text: <required> [optional]. */
export const plainBrackets = (s: string) =>
	s
		.replace(/[\uE000\uE002]/g, "<")
		.replace(/[\uE001\uE003]/g, ">")
		.replace(/\uE004/g, "[")
		.replace(/\uE005/g, "]")
		.replace(/[\uE006\uE007]/g, "");
/** Text with markers → HTML. */
const argHTML = (s: string) => finishText(escapeHtml(s));

/** Docs path ("/help/fun/eval") → site URL ("/help/fun/eval/"). */
export function siteURL(docsPath: string): string {
	if (docsPath === "/index") return "/";
	return docsURLPath(docsPath) + "/";
}

/** @name / #channel in example messages (HTML-escaped text) → mention chips, as Discord shows them. */
function mentionChips(html: string): string {
	return html.replace(
		/(^|[\s(>])([@#](?:inter·punct|[a-z][\w-]*))(?=[\s,.:;!?)<]|$)/gim,
		'$1<span class="mention">$2</span>',
	);
}

/** Discord-flavoured Markdown (as written in examples) → HTML, for the Discord-style example messages. */
function discordMarkdownToHTML(text: string): string {
	return escapeHtml(text.replace(/\\([^\w\s])/g, "$1"))
		.replace(/\uE000/g, "&lt;")
		.replace(/\uE001/g, "&gt;")
		.replace(
			/```(?:\w*\n)?([\s\S]*?)```/g,
			(_, c: string) =>
				'<pre class="codeblock"><code>' + c + "</code></pre>",
		)
		.replace(/`([^`\n]+)`/g, "<code>$1</code>")
		.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
		.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
		.replace(/__([^_]+)__/g, "<u>$1</u>")
		.replace(/~~([^~]+)~~/g, "<s>$1</s>")
		.replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, '<a href="$1">$1</a>')
		.replace(/^[\s\S]*$/, mentionChips)
		.replace(/\n/g, "<br>");
}

/** The website's text splits its arguments at its placeholder markers too. */
const SITE_TOKENS =
	/\uE002[^\uE003]*\uE003|\uE004[^\uE005]*\uE005|\[[^\]]*\]|\S+/g;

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

/** The slash form as plain text ("/purge count:<message count>"). */
export function slashFormOf(
	docs: DocsRegistry,
	textCommand: string,
): string | undefined {
	const f = siteSlashParts(docs, textCommand);
	return (
		f &&
		plainBrackets(
			[
				f.command,
				...f.args.map((a) => (a.name ? a.name + ":" : "") + a.value),
			].join(" "),
		)
	);
}

/**
 * A command reference. With a slash form, both forms are in the page and the slash/text
 * toggle (public/syntax.js + CSS) shows one. Arguments are placeholder pills; slash options
 * are shown as option chips, like Discord's command bar.
 */
export function commandHTML(
	docs: DocsRegistry,
	textCommand: string,
	href?: string,
): string {
	const text = "ip!" + argHTML(textCommand.trim());
	const slash = siteSlashParts(docs, textCommand);
	const inner = slash
		? `<span class="ip-form-slash">${escapeHtml(slash.command)}${slash.args
				.map(
					(a) =>
						" " +
						(a.name
							? `<span class="ip-opt"><span class="ip-opt-name">${escapeHtml(a.name)}</span>${argHTML(a.value)}</span>`
							: argHTML(a.value)),
				)
				.join("")}</span><span class="ip-form-text">${text}</span>`
		: text;
	const code = `<code class="ip-cmd">${inner}</code>`;
	return href ? `<a href="${escapeHtml(siteURL(href))}">${code}</a>` : code;
}

/** What {Emoji|name} shows on the website. */
export const EMOJI: { [key: string]: string } = {
	success: "✅",
	failure: "❌",
	warning: "⚠️",
};

/**
 * An example message, in the markup the demo's renderer draws (demo/ui/render.ts) so the
 * demo's Discord styles (public/discord.css, scoped to .ip-discord) draw it too.
 */
export function exampleMessage(
	who: "you" | "bot",
	contentDiscordMD: string,
): string {
	const [name, letter, colour] =
		who === "you"
			? ["you", "Y", "hsl(216 55% 45%)"]
			: ["inter·punct", "I", "hsl(260 55% 45%)"];
	const head =
		who === "you"
			? `<span class="author">${name}</span>`
			: `<span class="author bot">${name}</span><span class="app-tag">APP</span>`;
	return `<div class="ip-discord"><div class="msg"><div class="msg-main"><div class="avatar" style="background:${colour}" aria-hidden="true">${letter}</div><div class="msg-body"><div class="msg-head">${head}</div><div class="content">${discordMarkdownToHTML(contentDiscordMD)}</div></div></div></div></div>`;
}
