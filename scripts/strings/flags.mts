// strings/flags.txt: the strings the owner flagged in the review to come back to, each with a
// note saying what is wrong (a string whose code, not only its text, needs work).

import fs from "node:fs";
import path from "node:path";

export const FLAGS = "strings/flags.txt";

const HEADER = `# Strings the owner flagged in the string review to come back to (plans/string-review.md).
# Each line: the entry's key, the owner's note on what needs doing (JSON).
`;

/** The flagged strings' notes, by key. A missing file flags nothing. */
export function readFlags(root: string): Map<string, string> {
	const file = path.join(root, FLAGS);
	const out = new Map<string, string>();
	if (!fs.existsSync(file)) return out;
	for (const [i, line] of fs
		.readFileSync(file, "utf8")
		.split("\n")
		.entries()) {
		if (line === "" || line.startsWith("#")) continue;
		const m = /^([^\t"]+)\t(".*")$/.exec(line);
		if (!m) throw new Error(`${FLAGS}:${i + 1}: not a flagged string`);
		out.set(m[1]!, JSON.parse(m[2]!) as string);
	}
	return out;
}

/**
 * Flag `key` with `note`, or clear its flag when the note is blank. The file lists the flags
 * in the order of `keys` (the catalogs'), so a diff reads well; a flag on a key no longer in
 * them stays, at the end, since its note may still matter where the string went.
 */
export function setFlag(
	root: string,
	keys: readonly string[],
	key: string,
	note: string,
): void {
	const flags = readFlags(root);
	const trimmed = note.trim();
	if (trimmed) flags.set(key, trimmed);
	else flags.delete(key);
	const order = new Map(keys.map((k, i) => [k, i]));
	const lines = [...flags]
		.sort(
			([a], [b]) =>
				(order.get(a) ?? Infinity) - (order.get(b) ?? Infinity),
		)
		.map(([k, n]) => `${k}\t${JSON.stringify(n)}`);
	const file = path.join(root, FLAGS);
	if (lines.length === 0) {
		fs.rmSync(file, { force: true });
		return;
	}
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, HEADER + lines.join("\n") + "\n");
}
