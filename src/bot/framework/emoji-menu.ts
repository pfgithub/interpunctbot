// A menu of the server's custom emojis, as the rank and role-button pages have one: the
// first emojis the server has, a "No emoji" option, and "Type an emoji…", which opens a
// form for any emoji: a unicode one, or any of the server's (those the menu has no room
// for too).

import type { GuildCtx } from "./context";
import type { Catalog } from "./i18n";
import { MAX_SELECT_OPTIONS } from "./limits";
import type { Text } from "./markup";
import { code } from "./naming";
import { modal, type Action, type Modal } from "./message";
import { labelled, textInput } from "./modal";
import { customEmojiMarkup } from "../../lib/emoji-markup";

/** A server emoji as a menu lists it and a page shows it. */
export type MenuEmoji = { id: string; name: string; animated?: boolean };

/** The emojis an emoji menu holds: Discord's 25 options, less "No emoji" and "Type an emoji…". */
export const MAX_MENU_EMOJIS = MAX_SELECT_OPTIONS - 2;

/** A menu's value for its "No …" option ("No emoji", "No time"). */
export const NONE = "none";

/** The emoji menu's value that opens the form to type one. */
export const TYPE_EMOJI = "typed";

/** The form's field. */
export const EMOJI_FIELD = "emoji";

const asMenuEmoji = (e: MenuEmoji): MenuEmoji => ({
	id: e.id,
	name: e.name,
	...(e.animated ? { animated: true } : {}),
});

/** The server's custom emojis, as many as an emoji menu holds. */
export function serverEmojis(ctx: GuildCtx): MenuEmoji[] {
	return ctx.guilds
		.emojis(ctx.guild.id)
		.slice(0, MAX_MENU_EMOJIS)
		.map(asMenuEmoji);
}

/** How many of the server's custom emojis the menu has no room for. */
export function unlistedEmojis(ctx: GuildCtx): number {
	return Math.max(
		0,
		ctx.guilds.emojis(ctx.guild.id).length - MAX_MENU_EMOJIS,
	);
}

/**
 * The menu's last option, which opens the form; its line under says how many of the
 * server's emojis aren't listed, when some aren't.
 */
export const typeEmojiOption = (t: Catalog, unlisted: number) => ({
	label: t.framework.emojiMenu.type,
	description: unlisted
		? t.framework.emojiMenu.unlisted(unlisted)
		: t.framework.emojiMenu.typeHint,
	value: TYPE_EMOJI,
	emoji: "⌨️",
});

/** The form "Type an emoji…" opens; `action`: where its answer goes. */
export function emojiForm<M>(t: Catalog, action: Action<M>): Modal<M> {
	const said = t.framework.emojiMenu.form;
	return modal<M>({
		title: said.title,
		items: [
			labelled({
				label: said.label,
				description: said.description,
				key: EMOJI_FIELD,
				input: textInput({
					maxLength: 100,
					placeholder: said.placeholder,
				}),
			}),
		],
		...action,
	});
}

/** One unicode emoji (with its skin tone, flags and keycaps too), and nothing else. */
const UNICODE_EMOJI = /^\p{RGI_Emoji}$/v;

/**
 * An emoji typed in the form: a unicode one (as it is), or one of the server's custom
 * ones, written `<:name:id>`, `:name:`, its name or its id (its id, with how to show it);
 * or why it isn't one. Custom emojis of other servers are refused: inter·punct can't show
 * them on a button, and members of this server may not be able to use them.
 */
export function typedEmoji(
	ctx: GuildCtx,
	typed: string,
): { emoji: string; custom?: MenuEmoji } | { problem: Text } {
	const text = typed.trim();
	const said = ctx.t.framework.emojiMenu;
	if (UNICODE_EMOJI.test(text)) return { emoji: text };
	// U+FE0F (emoji presentation) left off, as some keyboards do
	if (UNICODE_EMOJI.test(`${text}\uFE0F`)) return { emoji: `${text}\uFE0F` };
	const emojis = ctx.guilds.emojis(ctx.guild.id);
	const markup = /^<a?:(\w*):(\d+)>$/.exec(text);
	const byId = markup?.[2] ?? (/^\d+$/.test(text) ? text : undefined);
	if (byId !== undefined) {
		const e = emojis.find((x) => x.id === byId);
		return e
			? { emoji: e.id, custom: asMenuEmoji(e) }
			: { problem: said.notThisServer(code(text)) };
	}
	const name = /^:?(\w+):?$/.exec(text)?.[1];
	const named =
		name === undefined
			? []
			: [
					...emojis.filter((x) => x.name === name),
					...emojis.filter(
						(x) =>
							x.name !== name &&
							x.name.toLowerCase() === name.toLowerCase(),
					),
				];
	const e = named[0];
	if (e) return { emoji: e.id, custom: asMenuEmoji(e) };
	return { problem: said.notAnEmoji(code(text)) };
}

/** An emoji as text: a unicode one as it is, a custom one by its markup. */
export function storedEmojiMarkup(
	emoji: string,
	known: readonly MenuEmoji[] = [],
): string {
	if (!/^\d+$/.test(emoji)) return emoji;
	return customEmojiMarkup(
		known.find((e) => e.id === emoji) ?? { id: emoji, name: "emoji" },
	);
}

/**
 * A name as an emoji's and a role's are matched: "SUB-10" and "sub10" match, as do
 * "Minecraft" and "minecraft" (lower case, letters and digits only).
 */
export function bareName(name: string): string {
	return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}
