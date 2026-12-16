// Discord's markdown as HTML for the demo UI (src/lib/discord-markdown.ts), with the names
// of the flow's users, roles and channels.

import { nameOf, type Names } from "../../sim/flow/view.ts";
import {
	inline as inlineMarkdown,
	renderMarkdown as render,
	type MdContext as LibContext,
} from "../../src/lib/discord-markdown.ts";

export {
	emojiUrl,
	escapeHtml,
	isJumbo,
} from "../../src/lib/discord-markdown.ts";

export type MdContext = {
	names: Names;
	/** the viewing user's id: mentions of them are highlighted */
	me?: string;
	/** for relative timestamps; default Date.now() */
	now?: number;
};

const lib = (ctx: MdContext): LibContext => ({
	name: (id) => nameOf(ctx.names, id),
	...(ctx.me !== undefined && { me: ctx.me }),
	...(ctx.now !== undefined && { now: ctx.now }),
	// the bot links to the website's editor; the demo has its own
	href: (url) =>
		url.replace(/^https:\/\/interpunct\.info\/editor(?=#|$)/, "/editor"),
});

/** One line (or a few) of inline markdown. */
export const inline = (text: string, ctx: MdContext): string =>
	inlineMarkdown(text, lib(ctx));

/** A message's (or embed's, or text display's) markdown as HTML. */
export const renderMarkdown = (text: string, ctx: MdContext): string =>
	render(text, lib(ctx));
