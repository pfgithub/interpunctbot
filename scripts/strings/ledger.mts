// strings/approved.txt: the strings the owner has approved for deploy, one per line, and
// how the bot's strings (extract.mts) compare with it.

import fs from "node:fs";
import path from "node:path";
import type { Entry } from "./extract.mts";

export const LEDGER = "strings/approved.txt";

const HEADER = `# The bot's user-facing strings the owner has approved (plans/string-review.md).
# A deploy needs every string in the code to be here. Agents: don't edit this file.
# Each line: id, the file the string is first in, the text (JSON).
`;

export type Approved = { id: string; file: string; text: string };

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
		const m = /^([0-9a-f]{12})\t([^\t]+)\t(".*")$/.exec(line);
		if (!m) throw new Error(`${LEDGER}:${i + 1}: not an approved string`);
		out.set(m[1]!, {
			id: m[1]!,
			file: m[2]!,
			text: JSON.parse(m[3]!) as string,
		});
	}
	return out;
}

/** Write the approved strings, sorted by file and then text, so a diff reads well. */
function writeLedger(root: string, approved: Iterable<Approved>): void {
	const lines = [...approved]
		.sort(
			(a, b) =>
				a.file.localeCompare(b.file) ||
				a.text.localeCompare(b.text) ||
				a.id.localeCompare(b.id),
		)
		.map((a) => `${a.id}\t${a.file}\t${JSON.stringify(a.text)}`);
	fs.mkdirSync(path.join(root, path.dirname(LEDGER)), { recursive: true });
	fs.writeFileSync(path.join(root, LEDGER), HEADER + lines.join("\n") + "\n");
}

/**
 * Approve `ids` (strings of `catalog`): the file keeps every approved string still in the
 * code and drops the ones no longer in it.
 */
export function approve(root: string, catalog: Entry[], ids: string[]): void {
	const ledger = readLedger(root);
	const byId = new Map(catalog.map((e) => [e.id, e]));
	for (const id of ids) {
		const e = byId.get(id);
		if (!e) throw new Error(`no string ${id} in the code`);
		ledger.set(id, { id, file: e.locations[0]!.file, text: e.text });
	}
	writeLedger(
		root,
		[...ledger.values()].filter((a) => byId.has(a.id)),
	);
}

export type Pending = Entry & {
	/** the approved text this one most likely replaces (same file, similar words) */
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
	const ids = new Set(catalog.map((e) => e.id));
	// approved texts no longer in the code: what changed strings were before
	const gone = [...ledger.values()].filter((a) => !ids.has(a.id));
	const approved: Entry[] = [];
	const pending: Pending[] = [];
	for (const e of catalog) {
		if (ledger.has(e.id)) {
			approved.push(e);
			continue;
		}
		const files = new Set(e.locations.map((l) => l.file));
		let best: { text: string; score: number } | undefined;
		for (const a of gone) {
			if (!files.has(a.file)) continue;
			const score = similarity(a.text, e.text);
			if (score >= 0.4 && (!best || score > best.score))
				best = { text: a.text, score };
		}
		pending.push(best ? { ...e, was: best.text } : e);
	}
	return { approved, pending };
}

/** How alike two texts are: the share of their words they have in common (0 to 1). */
export function similarity(a: string, b: string): number {
	const words = (s: string) =>
		s.toLowerCase().match(/[\p{L}\p{N}']+|\{\}/gu) ?? [];
	const wa = words(a);
	const wb = words(b);
	if (wa.length === 0 || wb.length === 0) return 0;
	const counts = new Map<string, number>();
	for (const w of wa) counts.set(w, (counts.get(w) ?? 0) + 1);
	let common = 0;
	for (const w of wb) {
		const n = counts.get(w) ?? 0;
		if (n > 0) {
			common++;
			counts.set(w, n - 1);
		}
	}
	return (2 * common) / (wa.length + wb.length);
}
