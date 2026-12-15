// Outside production the bot checks every registered docs page's markup before docs
// registration closes (confirmAllDocs, src/docs/confirm.ts): a page with an unknown docs
// function stops it at startup.

import { describe, expect, it } from "vitest";
import { confirmAllDocs } from "../../src/docs/confirm";
import { addDocsWebPage } from "../../src/docs/registry";

describe("confirmAllDocs", () => {
	it("passes good pages and throws on an unknown docs function", () => {
		addDocsWebPage(
			"/test/confirm/good",
			"Good",
			"A page.",
			"{Title|Good}\nUse {Code|ip!help}.",
		);
		expect(() => confirmAllDocs()).not.toThrow();
		addDocsWebPage(
			"/test/confirm/bad",
			"Bad",
			"A page.",
			"{NoSuchFunction|x}",
		);
		expect(() => confirmAllDocs()).toThrow(
			"dg function {NoSuchFunction} not found",
		);
	});
});
