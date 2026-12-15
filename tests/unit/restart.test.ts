// src/bot/features/debug/restart.ts: ip!restart's marker and the "Bot restarted" edit.

import { mkdtempSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	reportRestart,
	writeRestartMarker,
} from "../../src/bot/features/debug/restart";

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
		const edit = async (c: string, m: string, content: string) => {
			edits.push([c, m, content]);
		};
		await Promise.all([
			reportRestart(file, edit, 6_500),
			reportRestart(file, edit, 6_500),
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
		);
		expect(edits).toEqual([]);
	});

	it("KNOWN BUG: a marker without its message edits with undefined ids", async () => {
		const file = markerFile();
		writeFileSync(file, JSON.stringify({ atMs: 0 }));
		const edits: unknown[][] = [];
		await reportRestart(file, async (...a) => void edits.push(a), 0);
		expect(edits.map((e) => e.slice(0, 2))).toEqual([
			[undefined, undefined],
		]);
	});
});
