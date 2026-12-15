// Outside production the docs registry checks every page's markup when it is built
// (src/docs/registry.ts DocsRegistry): a page with an unknown docs function stops the bot
// at startup.

import { describe, expect, it } from "vitest";
import { DocsRegistry, webPage } from "../../src/docs/registry";

describe("the docs registry", () => {
	it("takes good pages and throws on an unknown docs function", () => {
		const good = webPage(
			"/test/confirm/good",
			"Good",
			"A page.",
			"{Title|Good}\nUse {Code|ip!help}.",
		);
		expect(() => new DocsRegistry([good], [])).not.toThrow();
		const bad = webPage(
			"/test/confirm/bad",
			"Bad",
			"A page.",
			"{NoSuchFunction|x}",
		);
		expect(() => new DocsRegistry([good, bad], [])).toThrow(
			"dg function {NoSuchFunction} not found",
		);
	});

	it("refuses two pages at one path", () => {
		const page = webPage("/test/twice", "Twice", "A page.", "Hi.");
		expect(() => new DocsRegistry([page, page], [])).toThrow(
			"Docs path must be unique: /test/twice",
		);
	});
});
