// Discord's markdown as HTML, as Discord shows it: code blocks, quotes, headers, subtext,
// lists, bold, italics, underline, strikethrough, spoilers, links, mentions, custom emoji,
// timestamps and command mentions. The demo draws messages with it (demo/ui/render.ts) and
// the website its help pages (src/bot/site/). Imports nothing: the demo's page loads it as
// it is (tests/unit/demo/ui/render.test.ts).

export type MdContext = {
	/** the name of a user, role or channel by its id */
	name?: (id: string) => string | undefined;
	/** the viewing user's id: mentions of them are highlighted */
	me?: string;
	/** for relative timestamps; default Date.now() */
	now?: number;
	/** where a link goes: the demo sends the website's editor to its own */
	href?: (url: string) => string;
	/** a heading of `level` (1 to 3) with `html` in it; default <h1>…<h3> */
	heading?: (level: number, html: string, text: string) => string;
	/** whether a link opens in a new tab (Discord's do); default yes */
	newTab?: (url: string) => boolean;
};

/** Discord's text channel icon, before a channel mention's name. */
const CHANNEL_ICON = [
	'<svg class="channel-icon" width="16" height="16" viewBox="0 0 24 24" aria-label="#">',
	'<path fill="currentColor" fill-rule="evenodd" d="',
	"M10.99 3.16A1 1 0 1 0 9 2.84L8.15 8H4a1 1 0 0 0 0 2h3.82l-.67 4H3a1 1 0 1 0 0 2h3.82l-.8 4.84a1 1 0 0 0 1.97.32L8.85 16h4.97l-.8 4.84a1 1 0 0 0 1.97.32l.86-5.16H20a1 1 0 1 0 0-2h-3.82l.67-4H21a1 1 0 1 0 0-2h-3.82l.8-4.84a1 1 0 1 0-1.97-.32L15.15 8h-4.97l.8-4.84Z",
	"M14.15 14l.67-4H9.85l-.67 4h4.97Z",
	'" clip-rule="evenodd"/>',
	"</svg>",
].join("");

export function escapeHtml(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

/** A custom emoji's picture; the bot's own emojis have id 0 here (src/bot/framework/app-emojis.ts) and come from the repo. */
export function emojiUrl(
	id: string,
	{ animated = false, name = "" }: { animated?: boolean; name?: string } = {},
): string {
	if (id === "0" && name)
		return `/emojis/${name}.${animated ? "gif" : "png"}`;
	return `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "webp"}?size=48`;
}

const DATE_STYLES = new Map<string, Intl.DateTimeFormatOptions>([
	["t", { timeStyle: "short" }],
	["T", { timeStyle: "medium" }],
	["d", { dateStyle: "short" }],
	["D", { dateStyle: "long" }],
	["f", { dateStyle: "long", timeStyle: "short" }],
	["F", { dateStyle: "full", timeStyle: "short" }],
]);

/** Units of a relative timestamp ("in 3 hours"), largest first, in seconds. */
const RELATIVE_UNITS: [string, number][] = [
	["day", 86400],
	["hour", 3600],
	["minute", 60],
	["second", 1],
];

function timestamp(seconds: number, style: string, now: number): string {
	const d = new Date(seconds * 1000);
	if (style === "R") {
		const diff = Math.round((d.getTime() - now) / 1000);
		const abs = Math.abs(diff);
		// the largest unit the time is at least one of
		const [unit, size] =
			RELATIVE_UNITS.find(([, s]) => abs >= s) ?? RELATIVE_UNITS.at(-1)!;
		const n = Math.round(abs / size);
		const amount = `${n} ${unit}${n === 1 ? "" : "s"}`;
		return diff >= 0 ? `in ${amount}` : `${amount} ago`;
	}
	return d.toLocaleString(
		"en-US",
		DATE_STYLES.get(style) ?? DATE_STYLES.get("f"),
	);
}

/** Discord's message icon, after a message link's channel. */
const MESSAGE_ICON = [
	'<svg class="message-icon" width="16" height="16" viewBox="0 0 24 24" aria-label="message">',
	'<path fill="currentColor" d="M12 2C6.48 2 2 6.03 2 11c0 2.4 1.05 4.58 2.76 6.2-.2 1.5-.9 2.9-1.98 3.98a.5.5 0 0 0 .4.85c2.1-.13 4.04-.9 5.58-2.12.99.26 2.08.4 3.24.4 5.52 0 10-4.03 10-9S17.52 2 12 2Z"/>',
	"</svg>",
].join("");

/** A link to a channel or a message on Discord, which Discord shows as a mention. */
const DISCORD_LINK =
	"https://(?:(?:ptb|canary)\\.)?discord(?:app)?\\.com/channels/(?:\\d+|@me)/(\\d+)(?:/(\\d+))?";

type Rule = {
	re: RegExp;
	render: (m: RegExpExecArray, ctx: MdContext) => string;
};

const link = (url: string, text: string, ctx: MdContext) =>
	`<a href="${escapeHtml(ctx.href?.(url) ?? url)}"${ctx.newTab?.(url) === false ? "" : ' target="_blank" rel="noreferrer"'}>${text}</a>`;

/** Inline rules, in priority order when two match at the same place. */
const RULES: Rule[] = [
	{ re: /\\([^\w\s])/, render: (m) => escapeHtml(m[1]!) },
	{
		re: /``([\s\S]+?)``|`([^`\n]+?)`/,
		render: (m) => `<code>${escapeHtml(m[1] ?? m[2]!)}</code>`,
	},
	{
		re: /<@!?(\d+)>/,
		render: (m, ctx) =>
			`<span class="mention${m[1] === ctx.me ? " me" : ""}">@${escapeHtml(ctx.name?.(m[1]!) ?? "unknown-user")}</span>`,
	},
	{
		re: /<@&(\d+)>/,
		render: (m, ctx) =>
			`<span class="mention role">@${escapeHtml(ctx.name?.(m[1]!) ?? "deleted-role")}</span>`,
	},
	{
		re: /<#(\d+)>/,
		render: (m, ctx) =>
			`<span class="mention channel-mention" data-channel="${m[1]}">${CHANNEL_ICON}${escapeHtml(ctx.name?.(m[1]!) ?? "unknown")}</span>`,
	},
	{
		re: /<(a?):(\w+):(\d+)>/,
		render: (m) =>
			`<img class="emoji" src="${emojiUrl(m[3]!, { animated: m[1] === "a", name: m[2] })}" alt=":${m[2]}:" title=":${m[2]}:">`,
	},
	{
		re: /<t:(-?\d+)(?::([tTdDfFR]))?>/,
		render: (m, ctx) =>
			`<span class="timestamp">${escapeHtml(timestamp(Number(m[1]!), m[2] ?? "f", ctx.now ?? Date.now()))}</span>`,
	},
	{
		// Discord draws these as mentions whether or not the message pings anyone
		re: /@(everyone|here)\b/,
		render: (m) => `<span class="mention">@${m[1]}</span>`,
	},
	{
		re: /<\/([\w -]+):(\d+)>/,
		render: (m) => `<span class="mention">/${escapeHtml(m[1]!)}</span>`,
	},
	{
		// Discord shows its own links as the channel, and a message icon for a message
		re: new RegExp(`<(${DISCORD_LINK})>|(${DISCORD_LINK})(?![\\w/])`),
		render: (m, ctx) => {
			const url = m[1] ?? m[4]!;
			const channel = m[2] ?? m[5]!;
			const message = m[3] ?? m[6];
			return `<a class="mention channel-mention${message ? " message-link" : ""}" href="${escapeHtml(ctx.href?.(url) ?? url)}"${ctx.newTab?.(url) === false ? "" : ' target="_blank" rel="noreferrer"'}>${CHANNEL_ICON}${escapeHtml(ctx.name?.(channel) ?? "unknown")}${message ? `<span class="link-sep">›</span>${MESSAGE_ICON}` : ""}</a>`;
		},
	},
	{
		re: /\[([^\]\n]+)\]\(<?(https?:\/\/[^\s)>]+)>?\)/,
		render: (m, ctx) => link(m[2]!, inline(m[1]!, ctx), ctx),
	},
	{
		re: /<(https?:\/\/[^\s>]+)>/,
		render: (m, ctx) => link(m[1]!, escapeHtml(m[1]!), ctx),
	},
	{
		re: /https?:\/\/[^\s<]*[^\s<.,:;"')\]]/,
		render: (m, ctx) => link(m[0], escapeHtml(m[0]), ctx),
	},
	{
		re: /\*\*([\s\S]+?)\*\*(?!\*)/,
		render: (m, ctx) => `<strong>${inline(m[1]!, ctx)}</strong>`,
	},
	{
		re: /__([\s\S]+?)__(?!_)/,
		render: (m, ctx) => `<u>${inline(m[1]!, ctx)}</u>`,
	},
	{
		re: /\*([^*\s](?:[\s\S]*?[^*\s])?)\*(?!\*)/,
		render: (m, ctx) => `<em>${inline(m[1]!, ctx)}</em>`,
	},
	{
		re: /(?<!\w)_([^_\n]+?)_(?!\w)/,
		render: (m, ctx) => `<em>${inline(m[1]!, ctx)}</em>`,
	},
	{
		re: /~~([\s\S]+?)~~/,
		render: (m, ctx) => `<s>${inline(m[1]!, ctx)}</s>`,
	},
	{
		re: /\|\|([\s\S]+?)\|\|/,
		render: (m, ctx) =>
			`<span class="spoiler" data-act="spoiler">${inline(m[1]!, ctx)}</span>`,
	},
];

/** One line (or a few) of inline markdown. */
export function inline(text: string, ctx: MdContext): string {
	let out = "";
	let rest = text;
	while (rest) {
		let best: { m: RegExpExecArray; rule: Rule } | undefined;
		for (const rule of RULES) {
			const m = rule.re.exec(rest);
			if (m && (!best || m.index < best.m.index)) best = { m, rule };
		}
		if (!best) {
			out += escapeHtml(rest);
			break;
		}
		out += escapeHtml(rest.slice(0, best.m.index));
		out += best.rule.render(best.m, ctx);
		rest = rest.slice(best.m.index + best.m[0].length);
	}
	return out;
}

/** A list's line: its indentation and its marker (`-`, `*` or `1.`). */
const LIST_ITEM = /^(\s*)([-*]|\d+\.) (?=.)/;

type ListItem = { indent: number; ordered: boolean; text: string };

/**
 * The list that starts at `items[from]`, as Discord nests them: an item indented more than
 * the one before it starts a list inside that one. Its kind (numbered or not) is its first
 * item's. Gives the HTML and where the list ends.
 */
function list(
	items: ListItem[],
	from: number,
	ctx: MdContext,
): { html: string; end: number } {
	const level = items[from]!.indent;
	const tag = items[from]!.ordered ? "ol" : "ul";
	const lis: string[] = [];
	let i = from;
	while (i < items.length && items[i]!.indent >= level) {
		let li = inline(items[i]!.text, ctx);
		i++;
		if (i < items.length && items[i]!.indent > level) {
			const inner = list(items, i, ctx);
			li += inner.html;
			i = inner.end;
		}
		lis.push(`<li>${li}</li>`);
	}
	return { html: `<${tag}>${lis.join("")}</${tag}>`, end: i };
}

/** Lines without code blocks: quotes, headers, subtext, lists and paragraphs. */
function blocks(lines: string[], ctx: MdContext): string {
	const out: string[] = [];
	let para: string[] = [];
	const flush = () => {
		if (para.length) out.push(para.map((l) => inline(l, ctx)).join("<br>"));
		para = [];
	};
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		let m: RegExpExecArray | null;
		if ((m = /^>>> ?(.*)$/.exec(line))) {
			flush();
			out.push(
				`<blockquote>${blocks([m[1]!, ...lines.slice(i + 1)], ctx)}</blockquote>`,
			);
			return out.join("");
		}
		if (/^> ?/.test(line)) {
			flush();
			const quoted: string[] = [];
			while (i < lines.length && /^> ?/.test(lines[i]!))
				quoted.push(lines[i++]!.replace(/^> ?/, ""));
			i--;
			out.push(`<blockquote>${blocks(quoted, ctx)}</blockquote>`);
		} else if ((m = /^(#{1,3}) (.+)$/.exec(line))) {
			flush();
			const n = m[1]!.length;
			const html = inline(m[2]!, ctx);
			out.push(ctx.heading?.(n, html, m[2]!) ?? `<h${n}>${html}</h${n}>`);
		} else if ((m = /^-# (.+)$/.exec(line))) {
			flush();
			out.push(`<div class="subtext">${inline(m[1]!, ctx)}</div>`);
		} else if (LIST_ITEM.test(line)) {
			flush();
			const items: ListItem[] = [];
			while (i < lines.length && LIST_ITEM.test(lines[i]!)) {
				const [, indent = "", marker = ""] = LIST_ITEM.exec(lines[i]!)!;
				items.push({
					indent: indent.length,
					ordered: /\d/.test(marker),
					text: lines[i++]!.replace(LIST_ITEM, ""),
				});
			}
			i--;
			out.push(list(items, 0, ctx).html);
		} else para.push(line);
	}
	flush();
	return out.join("");
}

/**
 * Whether Discord shows the text as large emoji: only custom and unicode emoji (and
 * spaces), at most 30 of them.
 */
export function isJumbo(text: string): boolean {
	const custom = text.match(/<a?:\w+:\d+>/g) ?? [];
	const rest = text.replace(/<a?:\w+:\d+>/g, "").replace(/\s/g, "");
	const unicode =
		rest.match(
			/\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3/gu,
		) ?? [];
	const leftover = rest.replace(
		/\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[#*0-9]\uFE0F?\u20E3|\uFE0F|\u200D/gu,
		"",
	);
	const count = custom.length + unicode.length;
	return leftover === "" && count > 0 && count <= 30;
}

/** A message's (or embed's, or text display's) markdown as HTML. */
export function renderMarkdown(text: string, ctx: MdContext): string {
	const out: string[] = [];
	const fence = /```(?:([\w+-]*)\n)?([\s\S]*?)```/g;
	let last = 0;
	for (const m of text.matchAll(fence)) {
		const before = text.slice(last, m.index).replace(/\n$/, "");
		if (before) out.push(blocks(before.split("\n"), ctx));
		out.push(
			`<pre class="codeblock"><code>${escapeHtml(m[2]!.replace(/\n$/, ""))}</code></pre>`,
		);
		last = m.index + m[0].length;
	}
	const after = text.slice(last).replace(/^\n/, "");
	if (after) out.push(blocks(after.split("\n"), ctx));
	return out.join("");
}

/**
 * A heading's id, made from its text: "Games and fun!" → "games-and-fun". The website gives
 * each heading in a help page this id (src/bot/site/markup.ts), and help links to it.
 */
export function headingId(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9 -]/g, "")
		.trim()
		.replace(/ +/g, "-");
}

/** HTML's entities the renderer writes, back to their characters. */
const ENTITIES = new Map([
	["&amp;", "&"],
	["&lt;", "<"],
	["&gt;", ">"],
	["&quot;", '"'],
	["&#39;", "'"],
]);

/**
 * Markdown as the plain text Discord shows of it, for what shows no markdown (a slash
 * description, a page's title in a list): its text, one line per block.
 */
export function markdownToPlain(text: string, ctx: MdContext = {}): string {
	return renderMarkdown(text, ctx)
		.replace(/<br>|<\/(h[1-3]|div|li|blockquote|pre|ul|ol)>/g, "\n")
		.replace(/<[^>]*>/g, "")
		.replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITIES.get(e) ?? e)
		.replace(/\n+$/, "");
}
