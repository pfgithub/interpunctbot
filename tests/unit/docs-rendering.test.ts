// Docs rendering details the scenario snapshots don't single out: plain titles and
// descriptions, links, emojis, ids, escaping and command names (src/docs/).

import { describe, expect, it } from "vitest";
import {
	DocsRegistry,
	topicDocsPage,
	type DocsCommand,
} from "../../src/docs/registry";
import {
	markupToDiscord,
	markupToMarkdown,
} from "../../src/docs/markup/discord";
import { renderMarkup } from "../../src/docs/markup/parse";
import { slashPlainText } from "../../src/docs/markup/plain";
import { SiteMarkup } from "../../src/docs/site/markup";
import { escapeDocsText } from "../../src/bot/framework/markup";

const docs = new DocsRegistry([], []);
const discord = { slash: false, prefix: "ip!", botMention: "@inter·punct" };
const LONG =
	"A first sentence. Then a second one, long enough that the whole text is well over a hundred characters.";

describe("docs rendering", () => {
	it("the website's plain descriptions are whole; only slash descriptions are cut to a sentence", () => {
		expect(new SiteMarkup(docs).plainTitle(LONG)).toBe(LONG);
		expect(slashPlainText(docs, LONG)).toBe("A first sentence.");
	});

	it("KNOWN BUG: Markdown's {Link} encodes the escaped URL", () => {
		expect(
			markupToMarkdown(docs, "{Link|https://interpunct.info/support}"),
		).toBe(
			"[https\\://interpunct.info/support](https%5C://interpunct.info/support)",
		);
	});

	it("KNOWN BUG: escapeDocsText escapes ] only before a quote, and a lone quote not at all", () => {
		expect(escapeDocsText('a] "b"')).toBe('a] "b"');
		expect(escapeDocsText('a]"')).toBe('a\\]"');
	});

	it("KNOWN BUG: {Emoji|sub10} shows nothing on the website", () => {
		expect(new SiteMarkup(docs).toSite("x{Emoji|sub10}y").trim()).toBe(
			"xy",
		);
	});

	it("KNOWN BUG: Discord's {LinkDocs} to a missing page is a list item", () => {
		expect(markupToDiscord(docs, "see {LinkDocs|/nowhere}", discord)).toBe(
			"see - /nowhere — (no help page)",
		);
	});

	it("KNOWN BUG: a heading's id goes into the website's HTML unescaped", () => {
		expect(new SiteMarkup(docs).toSite('{Heading|Hi|a"b}').trim()).toBe(
			'<h2 id="a"b">Hi</h2>',
		);
	});

	it("KNOWN BUG: a trailing backslash is dropped, not refused", () => {
		expect(
			renderMarkup("text\\", { text: (t) => t, call: () => "" }).raw,
		).toBe("text");
	});

	it("KNOWN BUG: an alias registered first takes a later command's own name", () => {
		const cmd = (name: string, aliases: string[]): DocsCommand => ({
			name,
			textNames: [name, ...aliases],
			slashPath: undefined,
			args: [],
			page: {
				path: "/help/" + name,
				docs: { description: name, examples: [] },
				usage: name,
				perms: { needs: [] },
			},
		});
		const registry = new DocsRegistry(
			[
				topicDocsPage({
					path: "/help/a",
					title: "a",
					summary: "a",
					short: "a",
				}),
				topicDocsPage({
					path: "/help/b",
					title: "b",
					summary: "b",
					short: "b",
				}),
			],
			[cmd("a", ["b"]), cmd("b", [])],
		);
		expect(registry.commandPath("b")).toBe("/help/a");
	});
});
