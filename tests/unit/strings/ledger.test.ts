// scripts/strings/ledger.mts: strings/approved.txt and which strings wait for review.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Entry } from "../../../scripts/strings/catalog.mts";
import {
	approve,
	LEDGER,
	readLedger,
	status,
} from "../../../scripts/strings/ledger.mts";

let root: string;
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "interpunct-ledger-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function entry(id: string, text: string): Entry {
	return {
		id,
		key: id,
		text,
		locations: [{ file: "src/bot/a.ts", line: 1, start: 0, end: 1 }],
	};
}

test("nothing is approved without the file", () => {
	const s = status([entry("x.hi", "Hi.")], readLedger(root));
	expect(s.approved).toEqual([]);
	expect(s.pending.map((p) => p.text)).toEqual(["Hi."]);
});

test("approving writes the string, and drops keys no longer in the catalogs", () => {
	approve(
		root,
		[entry("x.old", "Old text."), entry("x.kept", "Kept.")],
		["x.old", "x.kept"],
	);
	const now = [entry("x.kept", "Kept."), entry("x.new", "New text here.")];
	approve(root, now, ["x.new"]);
	const written = fs.readFileSync(path.join(root, LEDGER), "utf8");
	expect(written).toMatch(/Agents: don't edit this file\./);
	expect(written).toMatch(
		/\nx\.kept\t"Kept\."\nx\.new\t"New text here\."\n$/,
	);
	expect(status(now, readLedger(root)).pending).toEqual([]);
});

test("a key whose text changed waits again, saying what was approved", () => {
	approve(root, [entry("x.need", "You need Manage Roles.")], ["x.need"]);
	const { pending, approved } = status(
		[
			entry("x.need", "You need the Manage Roles permission."),
			entry("x.new", "New."),
		],
		readLedger(root),
	);
	expect(approved).toEqual([]);
	expect(pending[0]!.was).toBe("You need Manage Roles.");
	expect(pending[1]!.was).toBeUndefined();
});

test("a malformed line is an error, not an approval", () => {
	fs.mkdirSync(path.join(root, "strings"));
	fs.writeFileSync(path.join(root, LEDGER), "# header\nnot a line\n");
	expect(() => readLedger(root)).toThrow(/approved\.txt:2/);
});
