// src/docs/markup/discord.ts: docs markup as Discord's /help and usage answers show it.

import { describe, expect, it } from "vitest";
import { markupToDiscord } from "../../src/docs/markup/discord";
import { DocsRegistry } from "../../src/docs/registry";

const docs = new DocsRegistry([], []);
const asText = (prefix: string) => ({
	slash: false,
	prefix,
	botMention: "@inter·punct",
});

describe("a text command in docs markup, with the server's prefix", () => {
	it("{Command|…}: a prefix ending in a letter gets a space", () => {
		expect(markupToDiscord(docs, "{Command|purge 5}", asText("ip!"))).toBe(
			"`ip!purge 5`",
		);
		expect(markupToDiscord(docs, "{Command|purge 5}", asText("pls"))).toBe(
			"`pls purge 5`",
		);
		// KNOWN BUG: a prefix ending in a digit gets no space (typedCommand gives one)
		expect(markupToDiscord(docs, "{Command|purge 5}", asText("bot2"))).toBe(
			"`bot2purge 5`",
		);
	});

	it("{ExampleUserMessage|…}", () => {
		expect(
			markupToDiscord(
				docs,
				"{ExampleUserMessage|purge 5}",
				asText("ip!"),
			),
		).toBe("**you**: ip!purge 5");
		// KNOWN BUG: no space after a word prefix
		expect(
			markupToDiscord(
				docs,
				"{ExampleUserMessage|purge 5}",
				asText("pls"),
			),
		).toBe("**you**: plspurge 5");
	});
});
