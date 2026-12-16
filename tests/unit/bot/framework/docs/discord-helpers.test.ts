// src/bot/framework/docs/helpers.ts toDiscord: docs text as Discord's /help and usage answers show it.

import { describe, expect, it } from "vitest";
import { toDiscord } from "../../../../../src/bot/framework/docs/helpers";
import { DocsRegistry } from "../../../../../src/bot/framework/docs/registry";
import { en } from "../../../../../src/bot/catalogs";
import { piece, render } from "../../../../../src/bot/framework/text-tree";

const docs = new DocsRegistry(en, [], []);
const asText = (prefix: string) => ({
	slash: false,
	prefix,
	botMention: "@inter·punct",
});
const shown = (text: string, prefix = "ip!") =>
	render(toDiscord(docs, piece([text]), asText(prefix)));

describe("a text command in docs text, with the server's prefix", () => {
	it("{Command|…}: a prefix ending in a letter or digit gets a space", () => {
		expect(shown("{Command|purge 5}")).toBe("`ip!purge 5`");
		expect(shown("{Command|purge 5}", "pls")).toBe("`pls purge 5`");
		expect(shown("{Command|purge 5}", "bot2")).toBe("`bot2 purge 5`");
	});

	it("{Example|…}", () => {
		expect(shown("{Example|purge 5}")).toBe("**you**: ip!purge 5");
		expect(shown("{Example|purge 5}", "pls")).toBe("**you**: pls purge 5");
	});

	it("keeps the markdown around the calls as written", () => {
		expect(shown("**Run** {Command|purge 5} {Unknown|x}")).toBe(
			"**Run** `ip!purge 5` {Unknown|x}",
		);
	});

	it("binds calls inside a call's argument", () => {
		expect(shown("{Command|purge {Required|count}}")).toBe(
			"`ip!purge <count>`",
		);
	});
});
