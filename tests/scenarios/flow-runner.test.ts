// demo/flow/runner.ts as the demo and the flows use it: steps that don't wait.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { FlowSession } from "../../demo/flow/runner";
import type { Step } from "../../demo/flow/format";

describe("flow runner", () => {
	const t = useBot();

	it("KNOWN BUG: a press that doesn't wait never opens the form it gets", async () => {
		const session = new FlowSession(t.discord, {
			roles: [{ name: "Admin", permissions: ["Administrator"] }],
			users: [{ name: "admin", roles: ["Admin"], owner: true }],
			channels: [{ name: "mods" }],
		});
		expect((await session.start()).every((r) => r.ok)).toBe(true);
		const run = async (s: Step) => {
			const r = await session.run({ as: "admin", in: "mods", ...s });
			expect(r.error, JSON.stringify(s)).toBeUndefined();
		};
		await run({ slash: "autoban" });
		await run({ click: "Add words", wait: false });
		await run({ pause: 500 });
		const r = await session.run({
			as: "admin",
			in: "mods",
			submit: { "Words, one per line": "free nitro" },
		});
		expect(r.error).toBe("no form is open for admin");
	});
});
