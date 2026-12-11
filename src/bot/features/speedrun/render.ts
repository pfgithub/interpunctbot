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

export type Card = {
	url: string;
	/** markdown (already escaped) */
	title: string;
	description: string;
	footer: string;
	author?: { name: string; icon_url?: string; url: string };
	thumbnail?: string;
};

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
					color: 3092790,
					author: card.author && {
						name: card.author.name,
						url: card.author.url,
						iconUrl: card.author.icon_url,
					},
					url: url || undefined,
					thumbnail: card.thumbnail,
					// already escaped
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
