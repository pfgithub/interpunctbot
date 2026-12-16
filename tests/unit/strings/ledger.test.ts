// scripts/strings/ledger.mts: strings/approved.txt and which strings wait for review.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Entry, entryId } from "../../../scripts/strings/extract.mts";
import {
	approve,
	LEDGER,
	readLedger,
	similarity,
	status,
} from "../../../scripts/strings/ledger.mts";

let root: string;
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "interpunct-ledger-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function entry(text: string, file = "src/bot/a.ts"): Entry {
	return {
		id: entryId(text),
		text,
		locations: [{ file, line: 1, start: 0, end: 1, where: "" }],
	};
}

test("nothing is approved without the file", () => {
	const s = status([entry("Hi.")], readLedger(root));
	expect(s.approved).toEqual([]);
	expect(s.pending.map((p) => p.text)).toEqual(["Hi."]);
});

test("approving writes the string, and drops approved strings no longer in the code", () => {
	approve(
		root,
		[entry("Old text."), entry("Kept.")],
		[entryId("Old text."), entryId("Kept.")],
	);
	const now = [entry("New text here."), entry("Kept.")];
	approve(root, now, [entryId("New text here.")]);
	const written = fs.readFileSync(path.join(root, LEDGER), "utf8");
	expect(written).toMatch(/^# .*\n# .*Agents: don't edit this file\./);
	expect([...readLedger(root).values()].map((a) => a.text)).toEqual([
		"Kept.",
		"New text here.",
	]);
	expect(status(now, readLedger(root)).pending).toEqual([]);
});

test("a changed string says what approved text it replaces", () => {
	approve(
		root,
		[entry("You need Manage Roles to give ranks.")],
		[entryId("You need Manage Roles to give ranks.")],
	);
	const changed = entry(
		"You need the Manage Roles permission to give ranks.",
	);
	const other = entry("Something else entirely.");
	const { pending } = status([changed, other], readLedger(root));
	expect(pending[0]!.was).toBe("You need Manage Roles to give ranks.");
	expect(pending[1]!.was).toBeUndefined();
});

test("similarity counts shared words", () => {
	expect(similarity("a b c", "a b c")).toBe(1);
	expect(similarity("a b", "c d")).toBe(0);
});

test("a malformed line is an error, not an approval", () => {
	fs.mkdirSync(path.join(root, "strings"));
	fs.writeFileSync(path.join(root, LEDGER), "# header\nnot a line\n");
	expect(() => readLedger(root)).toThrow(/approved\.txt:2/);
});
