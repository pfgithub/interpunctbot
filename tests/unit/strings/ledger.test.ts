// scripts/strings/ledger.mts: strings/approved.txt and which entries wait for review.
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

function entry(key: string, source: string): Entry {
	return {
		key,
		source,
		kind: "value",
		location: { file: "src/bot/a.ts", line: 1, start: 0, end: 1 },
	};
}

test("nothing is approved without the file", () => {
	const s = status([entry("x.hi", '"Hi."')], readLedger(root));
	expect(s.approved).toEqual([]);
	expect(s.pending.map((p) => p.source)).toEqual(['"Hi."']);
});

test("approving writes the code, and drops keys no longer in the catalogs", () => {
	approve(
		root,
		[entry("x.old", '"Old text."'), entry("x.kept", "md`Kept.`")],
		["x.old", "x.kept"],
	);
	const now = [entry("x.kept", "md`Kept.`"), entry("x.new", '"New."')];
	approve(root, now, ["x.new"]);
	const written = fs.readFileSync(path.join(root, LEDGER), "utf8");
	expect(written).toMatch(/Agents: don't edit this file\./);
	expect(written).toMatch(
		/\nx\.kept\t"md`Kept\.`"\nx\.new\t"\\"New\.\\""\n$/,
	);
	expect(status(now, readLedger(root)).pending).toEqual([]);
});

test("an entry formatted otherwise stays approved; one whose code changed waits again", () => {
	approve(
		root,
		[entry("x.need", "(p: Text) => md`You need ${p}.`")],
		["x.need"],
	);
	const { pending, approved } = status(
		[
			entry("x.need", "(p: Text) =>\n\tmd`You need ${p}.`"),
			entry("x.new", '"New."'),
		],
		readLedger(root),
	);
	expect(approved.map((e) => e.key)).toEqual(["x.need"]);
	expect(pending.map((e) => e.key)).toEqual(["x.new"]);
	const changed = status(
		[entry("x.need", "(p: Text) => md`You need the ${p} permission.`")],
		readLedger(root),
	).pending[0]!;
	expect(changed.was).toBe("(p: Text) => md`You need ${p}.`");
});

test("a malformed line is an error, not an approval", () => {
	fs.mkdirSync(path.join(root, "strings"));
	fs.writeFileSync(path.join(root, LEDGER), "# header\nnot a line\n");
	expect(() => readLedger(root)).toThrow(/approved\.txt:2/);
});
