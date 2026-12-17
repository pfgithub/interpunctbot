// ip!restart's report (src/bot/features/debug/restart.ts): the bot process that becomes
// ready next finds the marker the restart left and edits its "Restarting..." message.

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";

const stateDir = mkdtempSync(path.join(tmpdir(), "ipbot-state-"));
const marker = path.join(stateDir, ".restarting");
writeFileSync(
	marker,
	JSON.stringify({
		channelId: "1000000000000000001",
		messageId: "1000000000000000002",
		atMs: Date.now() - 2_000,
	}),
);

describe("ip!restart's report", () => {
	// what the bot does as it becomes ready
	const t = useBot({ env: { INTERPUNCT_STATE_DIR: stateDir }, ownBot: true });
	afterAll(() => rmSync(stateDir, { recursive: true, force: true }));

	it("once ready, the bot edits the Restarting... message and removes the marker", async () => {
		t.bot.allowErrorLogs();
		const edit = () =>
			t.discord.calls.find(
				(c) =>
					c.route === "PATCH /channels/:channel/messages/:message" &&
					c.params.channel === "1000000000000000001" &&
					c.params.message === "1000000000000000002",
			);
		await vi.waitFor(() => expect(edit()).toBeDefined());
		expect(edit()!.body.content).toMatch(
			/^<:success:0> Bot restarted in \d/,
		);
		expect(existsSync(marker)).toBe(false);
	});
});
