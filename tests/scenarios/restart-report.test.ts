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

describe("ip!restart", () => {
	const ownerStateDir = mkdtempSync(path.join(tmpdir(), "ipbot-state-"));
	/** the bot's owner (config `owners`), who may restart it */
	const OWNER = "1000000000000000099";
	// the launcher starts the bot process again once it exits; timers 5× faster
	const t = useBot({
		botProcesses: 1,
		owners: [OWNER],
		timerScale: 5,
		env: { INTERPUNCT_STATE_DIR: ownerStateDir },
		ownBot: true,
	});
	afterAll(() => rmSync(ownerStateDir, { recursive: true, force: true }));

	it("the bot owner's ip!restart says Restarting..., and the next bot process edits it to say how long it took", async () => {
		// the launcher logs the exit as an error
		t.bot.allowErrorLogs();
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const owner = { ...t.discord.createUser("bot owner"), id: OWNER };
		guild.addMember(owner);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		const from = t.bot.events().length;
		t.discord.userSends(general, owner, "ip!restart");
		const restarting = await t.discord.waitForBotMessage(general, {
			after: start,
		});
		expect(restarting.body.content).toBe("<a:loading:0> Restarting...");
		await t.bot.waitForEvent({ event: "ready" }, { from, timeout: 30_000 });
		const edit = await t.discord.waitForCall(
			(c) =>
				c.route === "PATCH /channels/:channel/messages/:message" &&
				c.params.channel === general.id,
			{ after: start, timeout: 15_000 },
		);
		expect(edit.body.content).toMatch(/^<:success:0> Bot restarted in \d/);
	}, 60_000);
});
