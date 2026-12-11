// src/bot/features/debug/restart.ts: ip!restart's marker and the "Bot restarted" edit.

import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	reportRestart,
	writeRestartMarker,
} from "../../src/bot/features/debug/restart";

const markerFile = () =>
	path.join(mkdtempSync(path.join(tmpdir(), "restart-")), ".restarting");

describe("the restart report", () => {
	it("edits the Restarting... message once, from the first process to read the marker", async () => {
		const file = markerFile();
		await writeRestartMarker(file, {
			channel: "123",
			message: "456",
			at: 1_000,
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
			[
				"123",
				"456",
				"<:success:508840840416854026> Bot restarted in 5 seconds, 500ms.",
			],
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
});
