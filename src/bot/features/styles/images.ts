// The images and emojis the style samples show: Discord's default avatars and the bot's
// own emojis, all on Discord's CDN (no other hosts).

import { customEmojiUrl } from "../../../lib/emoji-markup";
import { emoji, MARKERS } from "../../framework";
import { customEmojiId } from "../../../lib/text";

/** The id of a custom emoji written as `<:name:id>`. */
function emojiId(markup: string): string {
	const id = customEmojiId(markup);
	if (!id) throw new Error("not a custom emoji: " + markup);
	return id;
}

/** Images on Discord's CDN: the default avatars and the bot's emojis. */
export const discordCdn = {
	/** one of Discord's six default avatars (0–5), 256 pixels */
	avatar: (n: number) => `https://cdn.discordapp.com/embed/avatars/${n}.png`,
	emoji: (markup: string, size = 128) =>
		customEmojiUrl(
			{ id: emojiId(markup), animated: markup.startsWith("<a:") },
			size,
		),
};

/** The reply markers (src/bot/framework/errors.ts), as custom emojis. */
export const markers = {
	get success() {
		return MARKERS.success[0];
	},
	get warning() {
		return MARKERS.warning[0];
	},
	get error() {
		return MARKERS.error[0];
	},
};

/** The bot's animated loading emoji, as debug and eval use it. */
export const loadingEmoji = () => emoji("loading");
