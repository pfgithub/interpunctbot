// strings/approved.txt: the strings the owner has approved for deploy, one per line, and
// how the bot's strings (catalog.mts) compare with it.

import fs from "node:fs";
import path from "node:path";
import { type Entry, tokensOf } from "./catalog.mts";

export const LEDGER = "strings/approved.txt";

const HEADER = `# The bot's user-facing strings the owner has approved (plans/string-review.md).
# A deploy needs every entry of the catalogs to be here, with the same code.
# Agents: don't edit this file.
# Each line: the entry's key, its code (JSON).
`;

export type Approved = { key: string; source: string };

/** The approved strings, by key. A missing file approves nothing. */
export function readLedger(root: string): Map<string, Approved> {
	const file = path.join(root, LEDGER);
	const out = new Map<string, Approved>();
	if (!fs.existsSync(file)) return out;
	for (const [i, line] of fs
		.readFileSync(file, "utf8")
		.split("\n")
		.entries()) {
		if (line === "" || line.startsWith("#")) continue;
		const m = /^([^\t"]+)\t(".*")$/.exec(line);
		if (!m) throw new Error(`${LEDGER}:${i + 1}: not an approved string`);
		out.set(m[1]!, { key: m[1]!, source: JSON.parse(m[2]!) as string });
	}
	return out;
}

/** Write the approved strings in the catalogs' order, so a diff reads well. */
function writeLedger(root: string, approved: Approved[]): void {
	const lines = approved.map((a) => `${a.key}\t${JSON.stringify(a.source)}`);
	fs.mkdirSync(path.join(root, path.dirname(LEDGER)), { recursive: true });
	fs.writeFileSync(path.join(root, LEDGER), HEADER + lines.join("\n") + "\n");
}

/**
 * Approve `keys` (entries of `catalog`) with their code now: the file keeps every approved
 * entry still in the catalogs and drops the ones no longer in them.
 */
export function approve(root: string, catalog: Entry[], keys: string[]): void {
	const ledger = readLedger(root);
	const byKey = new Map(catalog.map((e) => [e.key, e]));
	for (const key of keys) {
		const e = byKey.get(key);
		if (!e) throw new Error(`no entry ${key} in the catalogs`);
		ledger.set(key, { key, source: e.source });
	}
	writeLedger(
		root,
		catalog.flatMap((e) => {
			const a = ledger.get(e.key);
			return a ? [a] : [];
		}),
	);
}

export type Pending = Entry & {
	/** the code approved for this key before it changed */
	was?: string;
};

export type Status = {
	approved: Entry[];
	pending: Pending[];
};

/**
 * Which of the bot's strings are approved, and which wait (with what they replace). An
 * entry is approved while its code is the one approved, formatted in any way.
 */
export function status(
	catalog: Entry[],
	ledger: Map<string, Approved>,
): Status {
	const approved: Entry[] = [];
	const pending: Pending[] = [];
	for (const e of catalog) {
		const a = ledger.get(e.key);
		if (a && tokensOf(a.source) === tokensOf(e.source)) approved.push(e);
		else pending.push(a ? { ...e, was: a.source } : e);
	}
	return { approved, pending };
}
