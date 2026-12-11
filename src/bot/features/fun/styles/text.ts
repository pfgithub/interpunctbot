// Style samples of text: Discord's markdown, and mentions, timestamps and emoji
// (plans/ux-style.md section 1, DF8, DF10).

import * as fs from "fs";
import { appPath } from "../../../../paths";
import {
	md,
	mention,
	none,
	raw,
	slashMention,
	type Ctx,
	type Text,
} from "../../../framework";
import { RULES_EMOJI } from "../../games/lib";
import { LOADING, label, markers, send, type Topic } from "./common";

/** A message of the label and then the sample's markdown (trusted: it's this file's). */
const sample = (head: Text, markdown: string) =>
	({ text: raw(head.markdown + "\n" + markdown) }) as const;

const CODE = `\`\`\`ts
// a code block with a language
function greet(name: string): string {
	return \`Hello, \${name}!\`;
}
\`\`\`
\`\`\`
a code block without a language
\`\`\`
\`\`\`diff
- a removed line
+ an added line
\`\`\``;

/** Filler paragraphs, cut at a word so the whole message stays under 2000 characters. */
function longText(room: number): string {
	const sentence =
		"This paragraph is filler that shows how a long message wraps, how far apart its lines are, and where Discord puts the edges of the text. ";
	const paragraph = sentence.repeat(4).trim();
	let text = [paragraph, paragraph, paragraph, paragraph].join("\n\n");
	if (text.length > room) text = text.slice(0, text.lastIndexOf(" ", room));
	return text + " The end.";
}

const markdownSamples: [string, string][] = [
	[
		"headings and subtext",
		"# Heading 1\n## Heading 2\n### Heading 3\nNormal text under the headings.\n-# Subtext: the small print under a message.",
	],
	[
		"bold, italic, underline, strikethrough, inline code, spoilers and links",
		"**bold** · *italic* · __underline__ · ~~strikethrough~~ · ***bold italic*** · __*underline italic*__ · **__~~all of them~~__**\n" +
			"`inline code` · ||a spoiler: click it|| · **||a bold spoiler||**\n" +
			"[a masked link](https://interpunct.info) · [a masked link without a preview](<https://interpunct.info/help>) · <https://interpunct.info/help/fun> · https://interpunct.info",
	],
	["code blocks: with a language, without one, and a diff", CODE],
	[
		"block quotes: > for one line, >>> for the rest of the message",
		"> A one-line quote.\n> A second quoted line, with **bold** and `code`.\nText after the quote.\n>>> A quote with >>>:\neverything after it is quoted,\n\nempty lines too, to the end of the message.",
	],
	[
		"lists: bulleted, numbered and nested",
		"- A bullet\n- A bullet with **bold** and `code`\n  - A nested bullet\n    - Nested twice\n- A bullet with a long line that wraps onto a second line on a phone, so you can see how far the wrapped line is indented\n\n1. First\n2. Second\n   1. A nested number\n   2. Another one\n3. Third\n\n* A bullet with a star",
	],
];

export const markdownTopic: Topic = {
	summary:
		"headings, subtext, bold and the rest, code blocks, quotes, lists, links, spoilers, a long message",
	async post(ctx) {
		let n = 0;
		for (const [what, markdown] of markdownSamples)
			await send(ctx, sample(label("markdown", ++n, what), markdown));
		const head = label(
			"markdown",
			n + 1,
			"a long message, near 2000 characters",
		);
		await send(
			ctx,
			sample(head, longText(2000 - head.markdown.length - 20)),
		);
		return none;
	},
};

const FORMATS: [string, string][] = [
	["t", "short time"],
	["T", "long time"],
	["d", "short date"],
	["D", "long date"],
	["f", "short date and time (the default)"],
	["F", "long date and time"],
	["R", "relative"],
];

/** The paper soccer emojis the bot uses (config/emojis), the first few. */
function paperSoccerEmojis(count: number): string[] {
	const emojis = JSON.parse(
		fs.readFileSync(appPath("config/emojis/papersoccer.json"), "utf-8"),
	) as Record<string, string>;
	return Object.values(emojis).slice(0, count);
}

/** A role to mention: the server's highest role other than @everyone, if it has one. */
function someRole(ctx: Ctx): string | undefined {
	const guild = ctx.guild!.id; // the command requires a server
	return ctx.guilds
		.roles(guild)
		.filter((r) => r.id !== guild)
		.sort((a, b) => b.position - a.position)[0]?.id;
}

export const mentionsTopic: Topic = {
	summary:
		"member, role, channel and @everyone mentions (nobody is pinged), slash command mentions, timestamps, custom and unicode emoji, emoji-only messages",
	async post(ctx) {
		const me = mention({ user: ctx.user.id, ping: false });
		const bot = mention({ user: ctx.guilds.botUserId ?? "", ping: false });
		const role = someRole(ctx);
		await send(ctx, {
			text: md`${label("mentions", 1, "mentions; none of them pings anyone")}
Members: ${me} · ${bot}
Role: ${role ? mention({ role, ping: false }) : raw("(this server has no role to mention)")}
Channel: ${raw(`<#${ctx.channelId}>`)}
Everyone: ${raw("@everyone · @here")}
In a sentence: ${me} asked ${bot} to post in ${raw(`<#${ctx.channelId}>`)}.`,
		});
		await send(ctx, {
			text: md`${label("mentions", 2, "slash command mentions: click one to put the command in the message box")}
${slashMention("help")} · ${slashMention("autodelete add channel")} · ${slashMention("play rock_paper_scissors")}
A command without a known id shows as code: ${slashMention("styles")}`,
		});
		const now = Math.floor(ctx.now() / 1000);
		await send(ctx, {
			text: raw(
				label(
					"mentions",
					3,
					"timestamps: each reader sees their own time zone",
				).markdown +
					"\n" +
					FORMATS.map(
						([f, name]) =>
							`\`<t:…:${f}>\` ${name}: <t:${now}:${f}>`,
					).join("\n") +
					`\n\`<t:…>\` no format: <t:${now}>` +
					`\nAn hour ago: <t:${now - 3600}:R> · in three days: <t:${now + 3 * 86400}:R>`,
			),
		});
		const papersoccer = paperSoccerEmojis(3);
		await send(ctx, {
			text: raw(
				label(
					"mentions",
					4,
					"custom emoji: the bot's markers and game emojis",
				).markdown +
					`\nMarkers: ${markers.success} success · ${markers.warning} warning · ${markers.error} error` +
					`\nAnimated: ${LOADING} loading · Rules button: ${RULES_EMOJI}` +
					`\nPaper soccer (config/emojis): ${papersoccer.join(" ")}` +
					`\nIn a sentence: ${markers.success} The prefix is now \`!\`.`,
			),
		});
		await send(ctx, {
			text: raw(
				label("mentions", 5, "unicode emoji in text").markdown +
					"\nGames: 🪨 📄 ✂️ 🎲 · Tickets: 🗑️ 📝 · Fallback markers: ✅ ⚠ ❌\nSkin tone 👋🏽 · flag 🇳🇿 · joined 👩‍💻 · keycap 1️⃣",
			),
		});
		await send(ctx, {
			text: label(
				"mentions",
				6,
				"emoji-only messages: Discord shows the next two large",
			),
		});
		await send(ctx, { text: raw("🎉🪨📄✂️") });
		await send(ctx, {
			text: raw(markers.success + markers.warning + markers.error),
		});
		return none;
	},
};
