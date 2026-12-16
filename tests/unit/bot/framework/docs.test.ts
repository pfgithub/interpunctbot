// src/bot/framework/docs/command-docs.ts docsError: an /errors/… page's summary as the answer;
// docsUsage: a command page's usage line; hidden pages (CommandDocs.hidden).

import { describe, expect, it } from "vitest";
import { arg } from "../../../../src/bot/framework/args";
import { ArgError } from "../../../../src/bot/framework/args/core";
import { command } from "../../../../src/bot/framework/command";
import {
	docsError,
	docsUsage,
	commandPage,
	usageErrorText,
} from "../../../../src/bot/framework/docs/command-docs";
import { reply } from "../../../../src/bot/framework/response";
import { fakeDocs, testCtx } from "../../helpers/test-ctx";
import { en } from "../../../../src/bot/catalogs";
import { markdownOf } from "../../../../src/bot/framework";
import {
	bindCalls,
	piece,
	str,
	type TextNode,
} from "../../../../src/bot/framework/text-tree";

/** Docs text as a catalog has it. */
const docsText = (s: string) => piece([s]);

const docs = fakeDocs({
	page: (path: string) =>
		path === "/errors/thing-broke"
			? {
					title: docsText(""),
					usage: docsText(""),
					description: docsText("Try {Command|thing}."),
				}
			: path === "/help/thing"
				? {
						title: docsText("thing"),
						usage: docsText("{Command|thing} <what>"),
						description: docsText(""),
					}
				: undefined,
	toDiscord: (node: TextNode, opts: { slash: boolean; prefix: string }) =>
		bindCalls(node, (fn, args) =>
			str(
				fn === "Command"
					? (opts.slash ? "/" : opts.prefix) + args[0]
					: "",
			),
		),
});

describe("docsError", () => {
	it("renders the page for the surface, with the server's prefix and a link", async () => {
		const text = await docsError(
			testCtx({
				surface: "text",
				docs,
				settings: { loadPrefix: async () => "$" },
			}),
			"/errors/thing-broke",
		);
		expect(text.kind === "error" && markdownOf(text.error.text)).toBe(
			"Try $thing.\n\n> More Info: <https://interpunct.info/errors/thing-broke>",
		);
		const slash = await docsError(
			testCtx({ surface: "slash", docs }),
			"/errors/thing-broke",
		);
		expect(slash.kind === "error" && markdownOf(slash.error.text)).toMatch(
			/^Try \/thing\./,
		);
	});

	it("a missing page is a programming error", async () => {
		await expect(docsError(testCtx({ docs }), "/nope")).rejects.toThrow(
			"no docs page /nope",
		);
	});
});

describe("docsUsage", () => {
	it("the page's usage for the surface, with a link", async () => {
		const text = await docsUsage(
			testCtx({
				surface: "text",
				docs,
				settings: { loadPrefix: async () => "$" },
			}),
			"/help/thing",
		);
		expect(text.kind === "error" && markdownOf(text.error.text)).toBe(
			"Usage: $thing <what> (<https://interpunct.info/help/thing>)",
		);
	});
});

describe("hidden pages", () => {
	const removed = command({
		name: "vote",
		docs: {
			path: "/help/removed/vote",
			description: "removed",
			examples: [],
			hidden: true,
		},
		args: { n: arg.number({ description: "A number" }) },
		run: () => reply("ok"),
	});
	const hiddenDocs = {
		...docs,
		page: (path: string) =>
			path === "/help/removed/vote"
				? {
						title: docsText("vote"),
						usage: docsText("{Command|vote}"),
						description: docsText(""),
						hidden: true,
					}
				: docs.page(path),
	};

	it("a hidden command's help page says so", () => {
		expect(commandPage(removed, en)?.docs.hidden).toBe(true);
		expect(
			commandPage(
				{
					...removed,
					docs: { ...removed.docs, hidden: undefined },
				},
				en,
			)?.docs.hidden,
		).toBeUndefined();
	});

	it("a usage error doesn't link a hidden page (it isn't on the website)", () => {
		const answer = markdownOf(
			usageErrorText(removed, undefined, hiddenDocs, en, {
				slash: false,
				prefix: "ip!",
			}),
		);
		expect(answer).toBe(
			"There's more after the last option than I can use.\nUsage: ip!vote",
		);
		expect(answer).not.toContain("interpunct.info");
	});
});

describe("usage errors", () => {
	const vote = command({
		name: "vote",
		docs: {
			path: "/help/vote",
			description: "Vote.",
			examples: [],
			hidden: true,
		},
		args: {},
		run: () => reply("ok"),
	});
	const voteDocs = {
		...docs,
		page: (path: string) =>
			path === "/help/vote"
				? {
						title: docsText("vote"),
						usage: docsText("vote"),
						description: docsText(""),
						hidden: true,
					}
				: docs.page(path),
	};

	it("an argument error with a reason in words shows that reason", () => {
		const answer = usageErrorText(
			vote,
			ArgError.because(
				"I could not find the message you linked in <#1>.",
				"message not found",
			),
			voteDocs,
			en,
			{ slash: false, prefix: "ip!" },
		);
		expect(markdownOf(answer)).toBe(
			"I could not find the message you linked in <#1>.\nUsage: vote",
		);
	});
});
