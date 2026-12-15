// The help panel: what /help shows of a docs page, a topic's short part or a command's
// page, with an Open button for the settings area it's about and a link to the page on
// the website ("More on the website" when the page has a website-only rest, to #more).
// The website shows this same panel above the rest (tests/scenarios/help-site.test.ts
// records it), so a page's short part is written once for both.

import {
	button,
	container,
	docsURL,
	layout,
	raw,
	renderDocs,
	row,
	textBlock,
	type Button,
	type Ctx,
	type Layout,
} from "../../framework";
import { areaButton, isArea } from "../settings/home";

/**
 * The most a page's short part may take in Discord, rendered (Discord allows 4000 characters
 * of text in a whole panel: the rest is room for the title and what's added around it).
 * tests/scenarios/help-site.test.ts checks every page.
 */
export const SHORT_LIMIT = 3000;

/** The help panel for a docs page that exists. */
export async function helpPanel(ctx: Ctx, path: string): Promise<Layout> {
	const page = ctx.docs.page(path);
	if (!page) throw new Error("no docs page " + path);
	const text = (await renderDocs(ctx, ctx.docs.body(path) ?? ""))
		.replace(/\n\n+/g, "\n\n")
		.trim();
	const buttons: Button<never>[] = [];
	// settings are per server: no Open button in DMs
	if (page.panel !== undefined && isArea(page.panel) && ctx.guild)
		buttons.push(areaButton(page.panel));
	// a hidden page isn't on the website
	if (!page.hidden)
		buttons.push(
			button({
				label: page.more ? "More on the website" : "On the website",
				url:
					docsURL(path) +
					(ctx.surface === "text" ? "?syntax=text" : "") +
					(page.more ? "#more" : ""),
			}),
		);
	return layout([
		container({}, [textBlock(raw(text))]),
		...(buttons.length ? [row(...buttons)] : []),
	]);
}
