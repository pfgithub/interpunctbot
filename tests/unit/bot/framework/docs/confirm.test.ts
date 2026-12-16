// The docs registry's check (src/bot/framework/docs/registry.ts DocsRegistry.check, run at startup
// outside production and by the website build): a page that calls a helper wrongly, or one
// that links to a page or names a command that doesn't exist, fails it.

import { describe, expect, it } from "vitest";
import {
	DocsRegistry,
	topicDocsPage,
} from "../../../../../src/bot/framework/docs/registry";
import { en } from "../../../../../src/bot/catalogs";
import { piece } from "../../../../../src/bot/framework/text-tree";

/** Docs text as a catalog has it. */
const text = (s: string) => piece([s]);

describe("the docs registry", () => {
	it("takes good pages, and throws on a helper called wrongly", () => {
		const good = topicDocsPage({
			path: "/test/confirm/good",
			title: text("Good"),
			summary: text("A page."),
			short: text(
				"## Good\nUse `ip!help`, {Interpunct}, or {NoSuchHelper|x}.",
			),
		});
		expect(() => new DocsRegistry(en, [good], []).check()).not.toThrow();
		const bad = topicDocsPage({
			path: "/test/confirm/bad",
			title: text("Bad"),
			summary: text("A page."),
			short: text("{Emoji|nope} {Interpunct|x}"),
		});
		expect(() => new DocsRegistry(en, [good, bad], []).check()).toThrow(
			"docs call a helper wrongly or refer to what doesn't exist:\n" +
				"/test/confirm/bad: {Emoji|nope}: Invalid emoji nope\n" +
				"/test/confirm/bad: {Interpunct|x}: takes 0 arguments, got 1",
		);
	});

	it("throws on a link to a missing page or a reference to a missing command", () => {
		const linking = topicDocsPage({
			path: "/test/links",
			title: text("Links"),
			summary: text("A page."),
			short: text(
				"{LinkDocs|/test/nowhere}\n{CmdSummary|nosuch}\nUse {Command|nosuch thing}.",
			),
		});
		expect(() => new DocsRegistry(en, [linking], []).check()).toThrow(
			"docs call a helper wrongly or refer to what doesn't exist:\n" +
				"/test/links: links to a missing page /test/nowhere\n" +
				'/test/links: summarises a command with no page "nosuch"\n' +
				'/test/links: refers to a command that doesn\'t exist "nosuch thing"',
		);
	});

	it("refuses two pages at one path", () => {
		const page = topicDocsPage({
			path: "/test/twice",
			title: text("Twice"),
			summary: text("A page."),
			short: text("Hi."),
		});
		expect(() => new DocsRegistry(en, [page, page], [])).toThrow(
			"Docs path must be unique: /test/twice",
		);
	});
});
