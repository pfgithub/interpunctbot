// src/bot/framework/docs.ts docsError: an /errors/… page's summary as the answer.

import { describe, expect, it } from "vitest";
import { docsError } from "../../../src/bot/framework/docs";
import { testCtx } from "../../../src/bot/framework/testing";

const docs = {
	page: (path: string) =>
		path === "/errors/thing broke"
			? { usage: "", description: "Try {Command|thing}." }
			: undefined,
	body: () => undefined,
	commandPath: () => undefined,
	toDiscord: (dg: string, opts: { slash: boolean; prefix: string }) =>
		dg.replace(
			/\{Command\|(.*?)\}/g,
			(_m, c: string) => (opts.slash ? "/" : opts.prefix) + c,
		),
};

describe("docsError", () => {
	it("renders the page for the surface, with the server's prefix and a link", async () => {
		const text = await docsError(
			testCtx({
				surface: "text",
				docs,
				settings: { getPrefix: async () => "$" },
			}),
			"/errors/thing broke",
		);
		expect(text.kind === "error" && text.error.text.markdown).toBe(
			"Try $thing.\n\n> More Info: <https://interpunct.info/errors/thing-broke>",
		);
		const slash = await docsError(
			testCtx({ surface: "slash", docs }),
			"/errors/thing broke",
		);
		expect(slash.kind === "error" && slash.error.text.markdown).toMatch(
			/^Try \/thing\./,
		);
	});

	it("a missing page is a programming error", async () => {
		await expect(docsError(testCtx({ docs }), "/nope")).rejects.toThrow(
			"no docs page /nope",
		);
	});
});
