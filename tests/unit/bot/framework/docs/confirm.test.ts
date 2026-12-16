// The docs registry's check (src/bot/framework/docs/registry.ts DocsRegistry.check, run at startup
// outside production and by the website build): a page with an unknown docs function, or
// one that links to a page or names a command that doesn't exist, fails it.

import { describe, expect, it } from "vitest";
import {
	DocsRegistry,
	topicDocsPage,
} from "../../../../../src/bot/framework/docs/registry";
import { en } from "../../../../../src/bot/catalogs";

describe("the docs registry", () => {
	it("takes good pages and throws on an unknown docs function", () => {
		const good = topicDocsPage({
			path: "/test/confirm/good",
			title: "Good",
			summary: "A page.",
			short: "{Title|Good}\nUse {Code|ip!help}.",
		});
		expect(() => new DocsRegistry(en, [good], []).check()).not.toThrow();
		const bad = topicDocsPage({
			path: "/test/confirm/bad",
			title: "Bad",
			summary: "A page.",
			short: "{NoSuchFunction|x}",
		});
		expect(() => new DocsRegistry(en, [good, bad], []).check()).toThrow(
			"docs markup function {NoSuchFunction} not found",
		);
	});

	it("throws on a link to a missing page or a reference to a missing command", () => {
		const linking = topicDocsPage({
			path: "/test/links",
			title: "Links",
			summary: "A page.",
			short: "{LinkDocs|/test/nowhere}\n{CmdSummary|nosuch}\nUse {Command|nosuch thing}.",
		});
		expect(() => new DocsRegistry(en, [linking], []).check()).toThrow(
			"docs refer to what doesn't exist:\n" +
				"/test/links: links to a missing page /test/nowhere\n" +
				'/test/links: summarises a command with no page "nosuch"\n' +
				'/test/links: refers to a command that doesn\'t exist "nosuch thing"',
		);
	});

	it("refuses two pages at one path", () => {
		const page = topicDocsPage({
			path: "/test/twice",
			title: "Twice",
			summary: "A page.",
			short: "Hi.",
		});
		expect(() => new DocsRegistry(en, [page, page], [])).toThrow(
			"Docs path must be unique: /test/twice",
		);
	});
});
