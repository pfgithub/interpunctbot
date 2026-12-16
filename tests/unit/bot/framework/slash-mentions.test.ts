// src/bot/framework/slash-mentions.ts: slash command mentions from the registered commands' ids, code
// style without an id; and the docs markup's {SlashMention|…} (src/bot/framework/docs/markup/).

import { afterEach, describe, expect, it, vi } from "vitest";
import {
	commandId,
	setCommandIdRefresh,
	setCommandIds,
	slashMentionMarkdown,
	slashPathWords,
} from "../../../../src/bot/framework/slash-mentions";
import { slashMention } from "../../../../src/bot/framework/markup";
import {
	markupToDiscord,
	markupToMarkdown,
} from "../../../../src/bot/framework/docs/markup/discord";
import { confirmMarkup } from "../../../../src/bot/framework/docs/markup/functions";
import { markupToPlain } from "../../../../src/bot/framework/docs/markup/plain";
import { DocsRegistry } from "../../../../src/bot/framework/docs/registry";
import { en } from "../../../../src/bot/catalogs";
import { markdownOf } from "../../../../src/bot/framework";

const opts = { slash: true, prefix: "ip!", botMention: "@inter·punct" };
const docs = new DocsRegistry(en, [], []);

describe("slash command mentions", () => {
	afterEach(() => setCommandIds([]));

	it("are mentions with the top-level command's id", () => {
		setCommandIds([
			{ name: "purge", id: "111", type: 1 },
			{ name: "ticket", id: "222" },
		]);
		expect(slashMentionMarkdown("purge")).toBe("</purge:111>");
		expect(slashMentionMarkdown("/ticket welcome")).toBe(
			"</ticket welcome:222>",
		);
		expect(slashMentionMarkdown("ticket a b")).toBe("</ticket a b:222>");
		expect(markdownOf(slashMention("purge"))).toBe("</purge:111>");
	});

	it("are code style while the id is unknown", () => {
		setCommandIds([{ name: "purge", id: "111" }]);
		expect(slashMentionMarkdown("help")).toBe("`/help`");
		expect(slashMentionMarkdown("autodelete add channel")).toBe(
			"`/autodelete add channel`",
		);
	});

	it("skip message commands, which have no mention", () => {
		setCommandIds([{ name: "interpunct", id: "333", type: 3 }]);
		expect(commandId("interpunct")).toBeUndefined();
	});

	it("refuse what isn't a command path", () => {
		expect(slashPathWords("purge count:5")).toBeUndefined();
		expect(slashPathWords("a b c d")).toBeUndefined();
		expect(slashPathWords("Purge")).toBeUndefined();
		expect(() => slashMentionMarkdown("purge <count>")).toThrow(
			/not a slash command path/,
		);
	});

	it("read the ids again for a missing one, at most every 5 minutes", () => {
		const refresh = vi.fn(() => Promise.resolve());
		setCommandIdRefresh(refresh, 0);
		setCommandIds([{ name: "purge", id: "111" }]);
		expect(commandId("purge", 10 * 60_000)).toBe("111");
		expect(refresh).not.toHaveBeenCalled(); // known: nothing to read
		expect(commandId("help", 10 * 60_000)).toBeUndefined();
		expect(refresh).toHaveBeenCalledTimes(1);
		commandId("help", 11 * 60_000);
		expect(refresh).toHaveBeenCalledTimes(1);
		commandId("help", 16 * 60_000);
		expect(refresh).toHaveBeenCalledTimes(2);
	});
});

describe("{SlashMention|…} in docs markup", () => {
	afterEach(() => setCommandIds([]));

	it("is a mention in Discord, code style without an id", () => {
		expect(markupToDiscord(docs, "Use {SlashMention|purge}.", opts)).toBe(
			"Use `/purge`.",
		);
		setCommandIds([{ name: "purge", id: "111" }]);
		expect(markupToDiscord(docs, "Use {SlashMention|purge}.", opts)).toBe(
			"Use </purge:111>.",
		);
		// the same in text-command help: a mention is clickable on any surface
		expect(
			markupToDiscord(docs, "Use {SlashMention|purge}.", {
				...opts,
				slash: false,
			}),
		).toBe("Use </purge:111>.");
	});

	it("is code style on the website and in plain text", () => {
		setCommandIds([{ name: "purge", id: "111" }]);
		expect(
			markupToMarkdown(docs, "Use {SlashMention|nosuchcommand}."),
		).toBe("Use `/nosuchcommand`.");
		expect(
			markupToPlain(docs, "Use {SlashMention|ticket welcome}.", (c) => c),
		).toBe("Use /ticket welcome.");
	});

	it("is checked when docs are registered", () => {
		expect(() => confirmMarkup("{SlashMention|purge}")).not.toThrow();
		expect(() => confirmMarkup("{SlashMention|purge count:5}")).toThrow(
			/not a slash command/,
		);
	});
});
