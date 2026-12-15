// The bot process's REST client (src/transport/edge-rest.ts).

import { afterEach, describe, expect, it } from "vitest";
import { createRest } from "../../../src/transport/edge-rest";

describe("createRest", () => {
	const saved = process.env.INTERPUNCT_BOT_PROCESS;
	afterEach(() => {
		if (saved === undefined) delete process.env.INTERPUNCT_BOT_PROCESS;
		else process.env.INTERPUNCT_BOT_PROCESS = saved;
	});

	it("KNOWN BUG: every bot process takes all of Discord's global 50 requests a second", () => {
		process.env.INTERPUNCT_BOT_PROCESS = "1/2";
		expect(createRest().options.globalRequestsPerSecond).toBe(50);
	});
});
