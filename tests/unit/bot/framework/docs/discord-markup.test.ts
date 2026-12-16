// src/bot/framework/docs/markup/discord.ts: docs markup as Discord's /help and usage answers show it.

import { describe, expect, it } from "vitest";
import { markupToDiscord } from "../../../../../src/bot/framework/docs/markup/discord";
import { DocsRegistry } from "../../../../../src/bot/framework/docs/registry";
import { en } from "../../../../../src/bot/catalogs";

const docs = new DocsRegistry(en, [], []);
const asText = (prefix: string) => ({
	slash: false,
	prefix,
	botMention: "@inter·punct",
});

describe("a text command in docs markup, with the server's prefix", () => {
	it("{Command|…}: a prefix ending in a letter or digit gets a space", () => {
		expect(markupToDiscord(docs, "{Command|purge 5}", asText("ip!"))).toBe(
			"`ip!purge 5`",
		);
		expect(markupToDiscord(docs, "{Command|purge 5}", asText("pls"))).toBe(
			"`pls purge 5`",
		);
		expect(markupToDiscord(docs, "{Command|purge 5}", asText("bot2"))).toBe(
			"`bot2 purge 5`",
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
		expect(
			markupToDiscord(
				docs,
				"{ExampleUserMessage|purge 5}",
				asText("pls"),
			),
		).toBe("**you**: pls purge 5");
	});
});
