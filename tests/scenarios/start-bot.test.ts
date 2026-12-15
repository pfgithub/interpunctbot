// startBot (tests/harness/start-bot.ts) cleans up after itself: a bot that stops, or a start that
// fails partway, leaves no config dir (which holds the database) behind.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FakeDiscord } from "../harness/fake-discord";
import { startBot } from "../harness/start-bot";

// startBot makes its config dir in os.tmpdir(), which reads TMPDIR on each call
let tmp: string;
const savedTmp = process.env.TMPDIR;
beforeEach(() => {
	tmp = fs.mkdtempSync(path.join(os.tmpdir(), "start-bot-test-"));
	process.env.TMPDIR = tmp;
});
afterEach(() => {
	if (savedTmp === undefined) delete process.env.TMPDIR;
	else process.env.TMPDIR = savedTmp;
	fs.rmSync(tmp, { recursive: true, force: true });
});
const configDirs = () =>
	fs.readdirSync(tmp).filter((d) => d.startsWith("ipbot-test-"));

test("a start that fails before the edge runs removes its config dir", async () => {
	const discord = await FakeDiscord.start();
	const failing = startBot(discord, {
		beforeStart: () => {
			throw new Error("beforeStart failed");
		},
	});
	await expect(failing).rejects.toThrow("beforeStart failed");
	expect(configDirs()).toEqual([]);
	await discord.stop();
});

test("a start whose edge exits removes its config dir", async () => {
	const discord = await FakeDiscord.start();
	const failing = startBot(discord, {
		edgeEnv: { NODE_OPTIONS: "--require ./no-such-preload.cjs" },
	});
	await expect(failing).rejects.toThrow(/edge exited/);
	expect(configDirs()).toEqual([]);
	await discord.stop();
});
