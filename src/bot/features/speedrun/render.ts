// A run or a category's rules as an embed, or as plain text where the bot can't embed links.

import {
	embed,
	escapeMarkdown,
	raw,
	type LegacyMessage,
} from "../../framework";

/** What a reply shows; `title` and `description` are markdown, already escaped. */
export type Card = {
	url: string;
	title: string;
	description: string;
	footer: string;
	author?: { name: string; iconUrl?: string; url?: string };
	thumbnail?: string;
};

/** The embeds' side colour: the background of Discord's dark theme. */
const EMBED_COLOR = 0x2f3136;

/** How a card is posted: as an embed, or as plain text where the bot can't embed links. */
export type CardForm = "embed" | "text";

export function cardMessage(card: Card, form: CardForm): LegacyMessage {
	// the framework cuts an embed's fields and a message's text to Discord's limits
	const { title, description, footer, url } = card;
	if (form === "embed")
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
	if (card.author) {
		const link = card.author.url
			? ` <${escapeMarkdown(card.author.url)}>`
			: "";
		text += `By ${escapeMarkdown(card.author.name)}${link}\n\n`;
	}
	if (url) text += url + "\n";
	// the footer on a line of its own after the description, whatever it ends in
	text += `**${title}**\n\n${description.trimEnd()}\n${footer}`;
	return { text: raw(text) };
}
