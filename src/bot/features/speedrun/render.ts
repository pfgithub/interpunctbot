// A run or a category's rules as an embed, or as plain text where the bot can't embed links.

import { embed, raw, type Msg } from "../../framework";

/** Escapes markdown and @everyone/@here in text from speedrun.com or the user. */
export function escape(text: string): string {
	return text
		.replace(/(\*|_|`|~|\\|<|>|\[|\]"|'|\(|\))/g, "\\$1")
		.replace(/(@)(everyone|here)/g, "\\$1\u200b\\$2");
}

/** Embed fields keep at most 2000 characters. */
const cut = (text: string) =>
	text.length > 2000 ? text.substring(0, 1997) + "..." : text;

/** What a reply shows; `title` and `description` are markdown, already escaped. */
export type Card = {
	url: string;
	title: string;
	description: string;
	footer: string;
	author?: { name: string; iconUrl?: string; url: string };
	thumbnail?: string;
};

/** The embeds' side colour: the background of Discord's dark theme. */
const EMBED_COLOR = 0x2f3136;

export function cardMessage(card: Card, asEmbed: boolean): Msg {
	const title = cut(card.title);
	const description = cut(card.description);
	const footer = cut(card.footer);
	const url = cut(card.url);
	if (asEmbed)
		return {
			text: raw("\u200b"),
			embeds: [
				embed({
					color: EMBED_COLOR,
					author: card.author,
					url: url || undefined,
					thumbnail: card.thumbnail,
					title: raw(title),
					description: raw(description),
					footer,
				}),
			],
		};
	let text = "";
	if (card.author)
		text += `By ${escape(card.author.name)} <${escape(card.author.url)}>\n\n`;
	if (url) text += url + "\n";
	text += `**${title}**\n\n` + description + footer;
	return { text: raw(text) };
}
