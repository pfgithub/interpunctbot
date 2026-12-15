// Discord's custom emojis, as text and as images: the one place their markup and their CDN
// address are written.

/** A custom emoji as Discord writes it in text: `<:name:id>`, or `<a:name:id>` if animated. */
export function customEmojiMarkup(e: {
	id: string;
	name: string;
	animated?: boolean;
}): string {
	return `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`;
}

/** A custom emoji's image on Discord's CDN: a GIF if animated, else a PNG, `size` pixels if given. */
export function customEmojiUrl(
	e: { id: string; animated?: boolean },
	size?: number,
): string {
	const file = `${e.id}.${e.animated ? "gif" : "png"}`;
	return `https://cdn.discordapp.com/emojis/${file}${size === undefined ? "" : `?size=${size}`}`;
}
