// strings/flags.txt: the examples the owner flagged in the review to come back to, each with
// a note saying what is wrong there (such as a message whose code, not only its text, needs
// work).

import fs from "node:fs";
import path from "node:path";

export const FLAGS = "strings/flags.txt";

const HEADER = `# Examples the owner flagged in the string review to come back to (plans/string-review.md).
# Each line: the entry's key, then (JSON) the test that showed the example, which of the
# entry's examples from that test it is (from 0), the owner's note, and the example's text.
`;

/**
 * Where an example is: the test that recorded it (its label) and which of the entry's
 * examples from that test it is. It stays the same when the text changes, which a hash of
 * the example would not.
 */
export type ExampleAt = { test: string; n: number };

export type Flag = ExampleAt & {
	key: string;
	note: string;
	/** the example's text when it was flagged, to know it again once it is no longer recorded */
	text: string;
};

const same = (a: ExampleAt & { key: string }, b: ExampleAt & { key: string }) =>
	a.key === b.key && a.test === b.test && a.n === b.n;

/** The flagged examples. A missing file flags nothing. */
export function readFlags(root: string): Flag[] {
	const file = path.join(root, FLAGS);
	if (!fs.existsSync(file)) return [];
	const out: Flag[] = [];
	for (const [i, line] of fs
		.readFileSync(file, "utf8")
		.split("\n")
		.entries()) {
		if (line === "" || line.startsWith("#")) continue;
		const m = /^([^\t{]+)\t(\{.*\})$/.exec(line);
		if (!m) throw new Error(`${FLAGS}:${i + 1}: not a flagged example`);
		const { test, n, note, text } = JSON.parse(m[2]!) as Omit<Flag, "key">;
		out.push({ key: m[1]!, test, n, note, text });
	}
	return out;
}

/**
 * Flag an example with `flag.note`, or clear its flag when the note is blank. The file lists
 * the flags in the order of `keys` (the catalogs'), then by test, so a diff reads well; a flag
 * on a key no longer in them stays, at the end, since its note may still matter where the
 * string went.
 */
export function setFlag(
	root: string,
	keys: readonly string[],
	flag: Flag,
): void {
	const flags = readFlags(root).filter((f) => !same(f, flag));
	const note = flag.note.trim();
	if (note) flags.push({ ...flag, note });
	const order = new Map(keys.map((k, i) => [k, i]));
	const lines = flags
		.sort(
			(a, b) =>
				(order.get(a.key) ?? Infinity) -
					(order.get(b.key) ?? Infinity) ||
				a.key.localeCompare(b.key) ||
				a.test.localeCompare(b.test) ||
				a.n - b.n,
		)
		.map(
			(f) =>
				`${f.key}\t${JSON.stringify({ test: f.test, n: f.n, note: f.note, text: f.text })}`,
		);
	const file = path.join(root, FLAGS);
	if (lines.length === 0) {
		fs.rmSync(file, { force: true });
		return;
	}
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, HEADER + lines.join("\n") + "\n");
}
