// Pins what the bot registers at startup. Exact, in order: the slash command payloads in
// the order they are synced, the slash forms of text commands, and the element kinds and
// custom_id prefixes. Compared sorted, as sets: the docs pages and command help; nothing
// reads those registries in insertion order (the website sorts them, help looks them up
// by key). They register when createBot() builds the bot, in the order of the feature list
// (src/bot/features/list.ts) and of each feature's own lists, so moving code between
// features or reordering them can change any of this; the snapshot catches it.

import { describe, expect, it } from "vitest";
import { genDocs } from "../harness/gen-docs/run";

describe("registration order", () => {
	it("registers commands, docs and slash payloads in a fixed order", () => {
		const reg = genDocs("registration").dump as {
			docs: string[];
			commandHelp: string[];
			slash: unknown[];
		};
		for (const key of ["docs", "commandHelp"] as const) reg[key].sort();
		// only a check that the dump worked
		expect(reg.docs.length).toBeGreaterThan(10);
		expect(reg.slash.length).toBeGreaterThan(10);
		expect(reg).toMatchSnapshot();
	});
});
