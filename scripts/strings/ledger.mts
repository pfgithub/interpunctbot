// strings/approved.txt: the strings the owner has approved for deploy, one per line, and
// how the bot's strings (catalog.mts) compare with it.

import fs from "node:fs";
import path from "node:path";
import type { Entry } from "./catalog.mts";

export const LEDGER = "strings/approved.txt";

const HEADER = `# The bot's user-facing strings the owner has approved (plans/string-review.md).
# A deploy needs every string in the catalogs to be here, with the same text.
# Agents: don't edit this file.
# Each line: the string's key, the text (JSON).
`;

export type Approved = { id: string; text: string };

/** The approved strings, by id. A missing file approves nothing. */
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
		out.set(m[1]!, { id: m[1]!, text: JSON.parse(m[2]!) as string });
	}
	return out;
}

/** Write the approved strings in the catalogs' order, so a diff reads well. */
function writeLedger(root: string, approved: Approved[]): void {
	const lines = approved.map((a) => `${a.id}\t${JSON.stringify(a.text)}`);
	fs.mkdirSync(path.join(root, path.dirname(LEDGER)), { recursive: true });
	fs.writeFileSync(path.join(root, LEDGER), HEADER + lines.join("\n") + "\n");
}

/**
 * Approve `ids` (strings of `catalog`) with their text now: the file keeps every approved
 * string still in the catalogs and drops the ones no longer in them.
 */
export function approve(root: string, catalog: Entry[], ids: string[]): void {
	const ledger = readLedger(root);
	const byId = new Map(catalog.map((e) => [e.id, e]));
	for (const id of ids) {
		const e = byId.get(id);
		if (!e) throw new Error(`no string ${id} in the catalogs`);
		ledger.set(id, { id, text: e.text });
	}
	writeLedger(
		root,
		catalog.flatMap((e) => {
			const a = ledger.get(e.id);
			return a ? [a] : [];
		}),
	);
}

export type Pending = Entry & {
	/** the text approved for this key before it changed */
	was?: string;
};

export type Status = {
	approved: Entry[];
	pending: Pending[];
};

/** Which of the bot's strings are approved, and which wait (with what they replace). */
export function status(
	catalog: Entry[],
	ledger: Map<string, Approved>,
): Status {
	const approved: Entry[] = [];
	const pending: Pending[] = [];
	for (const e of catalog) {
		const a = ledger.get(e.id);
		if (a?.text === e.text) approved.push(e);
		else pending.push(a ? { ...e, was: a.text } : e);
	}
	return { approved, pending };
}
