// src/bot/features/debug/restart.ts: ip!restart's marker and the "Bot restarted" edit.

import { mkdtempSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	reportRestart,
	writeRestartMarker,
} from "../../../../../src/bot/features/debug/restart";
import { en } from "../../../../../src/bot/catalogs";
import type { Text } from "../../../../../src/bot/framework";
import { markdownOf } from "../../../../../src/bot/framework";

const dirs: string[] = [];
const markerFile = () => {
	const dir = mkdtempSync(path.join(tmpdir(), "restart-"));
	dirs.push(dir);
	return path.join(dir, ".restarting");
};
afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

describe("the restart report", () => {
	it("edits the Restarting... message once, from the first process to read the marker", async () => {
		const file = markerFile();
		await writeRestartMarker(file, {
			channelId: "123",
			messageId: "456",
			atMs: 1_000,
		});
		const edits: string[][] = [];
		const edit = async (c: string, m: string, content: Text) => {
			edits.push([c, m, markdownOf(content)]);
		};
		await Promise.all([
			reportRestart(file, edit, 6_500, en),
			reportRestart(file, edit, 6_500, en),
		]);
		expect(edits).toEqual([
			["123", "456", "<:success:0> Bot restarted in 5 seconds, 500ms."],
		]);
		expect(existsSync(file)).toBe(false);
	});

	it("does nothing without a marker", async () => {
		const edits: unknown[] = [];
		await reportRestart(
			markerFile(),
			async (...a) => void edits.push(a),
			0,
			en,
		);
		expect(edits).toEqual([]);
	});

	it("a marker without its message is refused, with no edit", async () => {
		const file = markerFile();
		writeFileSync(file, JSON.stringify({ atMs: 0 }));
		const edits: unknown[][] = [];
		await expect(
			reportRestart(file, async (...a) => void edits.push(a), 0, en),
		).rejects.toThrow("isn't one");
		expect(edits).toEqual([]);
	});
});
