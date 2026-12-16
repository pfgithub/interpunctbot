// Docs rendering details the scenario snapshots don't single out: plain titles and
// descriptions, links, emojis, ids, escaping and command names (src/bot/framework/docs/, src/bot/site/).

import { describe, expect, it } from "vitest";
import {
	DocsRegistry,
	topicDocsPage,
	type DocsCommand,
} from "../../../../../src/bot/framework/docs/registry";
import {
	markupToDiscord,
	markupToMarkdown,
} from "../../../../../src/bot/framework/docs/markup/discord";
import { renderMarkup } from "../../../../../src/bot/framework/docs/markup/parse";
import { slashPlainText } from "../../../../../src/bot/framework/docs/markup/plain";
import { SiteMarkup } from "../../../../../src/bot/site/markup";
import { escapeDocsText } from "../../../../../src/bot/framework/markup";
import { en } from "../../../../../src/bot/catalogs";

const docs = new DocsRegistry(en, [], []);
const discord = { slash: false, prefix: "ip!", botMention: "@inter·punct" };
const LONG =
	"A first sentence. Then a second one, long enough that the whole text is well over a hundred characters.";

describe("docs rendering", () => {
	it("the website's plain descriptions are whole; only slash descriptions are cut to a sentence", () => {
		expect(new SiteMarkup(docs).plainTitle(LONG)).toBe(LONG);
		expect(slashPlainText(docs, LONG)).toBe("A first sentence.");
	});

	it("Markdown's {Link} links to the URL as written", () => {
		expect(
			markupToMarkdown(docs, "{Link|https://interpunct.info/support}"),
		).toBe(
			"[https\\://interpunct.info/support](https://interpunct.info/support)",
		);
	});

	it('escapeDocsText escapes every ] and "', () => {
		expect(escapeDocsText('a] "b"')).toBe('a\\] \\"b\\"');
		expect(escapeDocsText('a]"')).toBe('a\\]\\"');
	});

	it("{Emoji|sub10} shows its name on the website", () => {
		expect(new SiteMarkup(docs).toSite("x{Emoji|sub10}y").trim()).toBe(
			"x:sub10:y",
		);
	});

	it("Discord's {LinkDocs} to a missing page says so inline, as Markdown's does", () => {
		expect(markupToDiscord(docs, "see {LinkDocs|/nowhere}", discord)).toBe(
			"see (no help page)",
		);
		expect(markupToMarkdown(docs, "see {LinkDocs|/nowhere}")).toBe(
			"see (no help page)",
		);
	});

	it("a heading's id is escaped in the website's HTML", () => {
		expect(new SiteMarkup(docs).toSite('{Heading|Hi|a"b}').trim()).toBe(
			'<h2 id="a&quot;b">Hi</h2>',
		);
	});

	it("a trailing backslash is refused as malformed markup", () => {
		expect(() =>
			renderMarkup("text\\", { text: (t) => t, call: () => "" }),
		).toThrow("A \\ at the end escapes nothing");
	});

	it("a command's own name wins over another command's alias", () => {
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
			en,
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
		expect(registry.commandPath("b")).toBe("/help/b");
	});
});
