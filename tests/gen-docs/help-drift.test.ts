// Help in step with the code (src/bot/site/drift.ts): every command has a help entry, every link
// between pages leads somewhere, every page's short part fits one /help panel, every settings
// area a page names exists, and every command has an example whose command exists. The
// website build checks the same, but this fails first, with the list of what to fix.

import { describe, expect, it } from "vitest";
import { dumpDocs } from "../harness/gen-docs/pages";

describe("help drift", () => {
	it("help matches the commands", () => {
		expect(dumpDocs().drift).toEqual([]);
	}, 60_000);
});
