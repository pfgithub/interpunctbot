// Outside production the docs registry checks every page's markup when it is built
// (src/docs/registry.ts DocsRegistry): a page with an unknown docs function, or one that
// links to a page or names a command that doesn't exist, stops the bot at startup.

import { describe, expect, it } from "vitest";
import { DocsRegistry, topicPage } from "../../src/docs/registry";

describe("the docs registry", () => {
	it("takes good pages and throws on an unknown docs function", () => {
		const good = topicPage(
			"/test/confirm/good",
			"Good",
			"A page.",
			"{Title|Good}\nUse {Code|ip!help}.",
		);
		expect(() => new DocsRegistry([good], [])).not.toThrow();
		const bad = topicPage(
			"/test/confirm/bad",
			"Bad",
			"A page.",
			"{NoSuchFunction|x}",
		);
		expect(() => new DocsRegistry([good, bad], [])).toThrow(
			"docs markup function {NoSuchFunction} not found",
		);
	});

	it("throws on a link to a missing page or a reference to a missing command", () => {
		const linking = topicPage(
			"/test/links",
			"Links",
			"A page.",
			"{LinkDocs|/test/nowhere}\n{CmdSummary|nosuch}\nUse {Command|nosuch thing}.",
		);
		expect(() => new DocsRegistry([linking], [])).toThrow(
			"docs refer to what doesn't exist:\n" +
				"/test/links: links to a missing page /test/nowhere\n" +
				'/test/links: summarises a command with no page "nosuch"\n' +
				'/test/links: refers to a command that doesn\'t exist "nosuch thing"',
		);
	});

	it("refuses two pages at one path", () => {
		const page = topicPage("/test/twice", "Twice", "A page.", "Hi.");
		expect(() => new DocsRegistry([page, page], [])).toThrow(
			"Docs path must be unique: /test/twice",
		);
	});
});
