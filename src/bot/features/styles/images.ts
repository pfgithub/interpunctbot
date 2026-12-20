// The images and emojis the style samples show: Discord's default avatars and the bot's
// own emojis, all on Discord's CDN (no other hosts).

import { customEmojiId, customEmojiUrl } from "../../../lib/emoji-markup";
import { emoji, MARKERS } from "../../framework";

/**
 * The id of a custom emoji written as `<:name:id>`; 0 (no picture) for a bot emoji's stand-in
 * while its id isn't read yet (src/bot/framework/app-emojis.ts).
 */
function emojiId(markup: string): string {
	return customEmojiId(markup) ?? "0";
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
