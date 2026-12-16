// Docs rendering details the scenario snapshots don't single out: plain titles and
// descriptions, links, emojis, heading ids, escaping and command names
// (src/bot/framework/docs/, src/bot/site/).

import { describe, expect, it } from "vitest";
import {
	DocsRegistry,
	topicDocsPage,
	type DocsCommand,
} from "../../../../../src/bot/framework/docs/registry";
import {
	slashPlainText,
	toDiscord,
	toMarkdown,
	toPlain,
} from "../../../../../src/bot/framework/docs/helpers";
import { SiteDocs } from "../../../../../src/bot/site/markup";
import { escapeDocsText } from "../../../../../src/bot/framework/markup";
import { en } from "../../../../../src/bot/catalogs";
import { piece, render } from "../../../../../src/bot/framework/text-tree";

const docs = new DocsRegistry(en, [], []);
const discord = { slash: false, prefix: "ip!", botMention: "@inter·punct" };
const text = (s: string) => piece([s]);
const LONG =
	"A first sentence. Then a second one, long enough that the whole text is well over a hundred characters.";

describe("docs rendering", () => {
	it("the website's plain descriptions are whole; only slash descriptions are cut to a sentence", () => {
		expect(new SiteDocs(docs).plainTitle(text(LONG))).toBe(LONG);
		expect(slashPlainText(docs, text(LONG))).toBe("A first sentence.");
	});

	it("plain text keeps a link's text and drops the markdown", () => {
		expect(
			toPlain(
				docs,
				text(
					"**See** [the support server](https://interpunct.info/support)",
				),
			),
		).toBe("See the support server");
	});

	it('escapeDocsText escapes every ] and "', () => {
		expect(escapeDocsText('a] "b"')).toBe('a\\] \\"b\\"');
		expect(escapeDocsText('a]"')).toBe('a\\]\\"');
	});

	it("{Emoji|sub10} shows its name on the website", () => {
		expect(new SiteDocs(docs).toSite(text("x{Emoji|sub10}y"))).toBe(
			'<div class="ip-docs">x:sub10:y</div>',
		);
	});

	it("the website draws Discord's markdown, a heading with an id from its text", () => {
		expect(
			new SiteDocs(docs).toSite(
				text('### Hi "you"\n**bold** <b>\n- one'),
			),
		).toBe(
			'<div class="ip-docs"><h2 id="hi-you">Hi &quot;you&quot;</h2><strong>bold</strong> &lt;b&gt;<ul><li>one</li></ul></div>',
		);
	});

	it("Discord's {LinkDocs} to a missing page says so inline, as Markdown's does", () => {
		expect(
			render(toDiscord(docs, text("see {LinkDocs|/nowhere}"), discord)),
		).toBe("see (no help page)");
		expect(toMarkdown(docs, text("see {LinkDocs|/nowhere}"))).toBe(
			"see (no help page)",
		);
	});

	it("a command's own name wins over another command's alias", () => {
		const cmd = (name: string, aliases: string[]): DocsCommand => ({
			name,
			textNames: [name, ...aliases],
			slashPath: undefined,
			args: [],
			page: {
				path: "/help/" + name,
				docs: { description: text(name), examples: [] },
				usage: text(name),
				perms: { needs: [] },
			},
		});
		const page = (name: string) =>
			topicDocsPage({
				path: "/help/" + name,
				title: text(name),
				summary: text(name),
				short: text(name),
			});
		const registry = new DocsRegistry(
			en,
			[page("a"), page("b")],
			[cmd("a", ["b"]), cmd("b", [])],
		);
		expect(registry.commandPath("b")).toBe("/help/b");
	});
});
