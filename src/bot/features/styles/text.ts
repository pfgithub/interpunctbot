// Style samples of text: Discord's markdown, and mentions, timestamps and emoji.

import {
	emoji,
	markup,
	MAX_CONTENT,
	mention,
	noAnswer,
	raw,
	slashMention,
	type Text,
} from "../../framework";
import { rulesEmoji } from "../games/shared/buttons";
import { loadingEmoji, markers } from "./images";
import { sampleLabel, postSample, someRole, type Topic } from "./topic";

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

/** Filler paragraphs, cut at a word to fit in `room` characters with " The end." after. */
function longText(room: number): string {
	const sentence =
		"This paragraph is filler that shows how a long message wraps, how far apart its lines are, and where Discord puts the edges of the text. ";
	const paragraph = sentence.repeat(4).trim();
	let text = [paragraph, paragraph, paragraph, paragraph].join("\n\n");
	const end = " The end.";
	if (text.length + end.length > room)
		text = text.slice(0, text.lastIndexOf(" ", room - end.length));
	return text + end;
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
			await postSample(
				ctx,
				sample(sampleLabel("markdown", ++n, what), markdown),
			);
		const head = sampleLabel(
			"markdown",
			n + 1,
			`a long message, near ${MAX_CONTENT} characters`,
		);
		await postSample(
			ctx,
			// the label, a newline and the filler
			sample(head, longText(MAX_CONTENT - head.markdown.length - 1)),
		);
		return noAnswer;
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

export const mentionsTopic: Topic = {
	summary:
		"member, role, channel and @everyone mentions (nobody is pinged), slash command mentions, timestamps, custom and unicode emoji, emoji-only messages",
	async post(ctx) {
		const me = mention({ user: ctx.user.id, ping: false });
		const botId = ctx.guilds.botUserId;
		// the bot's own mention, once it knows its id
		const bot =
			botId === undefined
				? markup``
				: markup` · ${mention({ user: botId, ping: false })}`;
		const role = someRole(ctx);
		await postSample(ctx, {
			text: markup`${sampleLabel("mentions", 1, "mentions; none of them pings anyone")}
Members: ${me}${bot}
Role: ${role ? mention({ role, ping: false }) : raw("(this server has no role to mention)")}
Channel: ${raw(`<#${ctx.channelId}>`)}
Everyone: ${raw("@everyone · @here")}
In a sentence: ${me} asked ${bot} to post in ${raw(`<#${ctx.channelId}>`)}.`,
		});
		await postSample(ctx, {
			text: markup`${sampleLabel("mentions", 2, "slash command mentions: click one to put the command in the message box")}
${slashMention("help")} · ${slashMention("autodelete")} · ${slashMention("play")}
A command without a known id shows as code: ${slashMention("styles")}`,
		});
		const now = Math.floor(ctx.now() / 1000);
		await postSample(ctx, {
			text: raw(
				sampleLabel(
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
		await postSample(ctx, {
			text: raw(
				sampleLabel(
					"mentions",
					4,
					"custom emoji: the bot's markers and game emojis",
				).markdown +
					`\nMarkers: ${markers.success} success · ${markers.warning} warning · ${markers.error} error` +
					`\nAnimated: ${loadingEmoji()} loading · Rules button: ${rulesEmoji()}` +
					`\nPaper soccer: ${["ps_00000001", "ps_01111114", "ps_00111110"].map(emoji).join(" ")}` +
					`\nIn a sentence: ${markers.success} The prefix is now \`!\`.`,
			),
		});
		await postSample(ctx, {
			text: raw(
				sampleLabel("mentions", 5, "unicode emoji in text").markdown +
					"\nGames: 🪨 📄 ✂️ 🎲 · Tickets: 🗑️ 📝 · Fallback markers: ✅ ⚠ ❌\nSkin tone 👋🏽 · flag 🇳🇿 · joined 👩‍💻 · keycap 1️⃣",
			),
		});
		await postSample(ctx, {
			text: sampleLabel(
				"mentions",
				6,
				"emoji-only messages: Discord shows the next two large",
			),
		});
		await postSample(ctx, { text: raw("🎉🪨📄✂️") });
		await postSample(ctx, {
			text: raw(markers.success + markers.warning + markers.error),
		});
		return noAnswer;
	},
};
