// Writing an entry's new code back into its strings file, in place of its code there, then
// formatting the file as the project does.

import fs from "node:fs";
import path from "node:path";
import type { Entry } from "./catalog.mts";

/**
 * Put `code` in place of `entry`'s code in its file. Returns the file (relative). Throws,
 * changing nothing, if the place no longer holds the entry's code (the file changed since
 * it was read).
 */
export function rewrite(root: string, entry: Entry, code: string): string {
	const { file, start, end, line } = entry.location;
	const full = path.join(root, file);
	const text = fs.readFileSync(full, "utf8");
	if (text.slice(start, end) !== entry.source)
		throw new Error(
			`${file}:${line} changed while it was being saved: try again`,
		);
	fs.writeFileSync(full, text.slice(0, start) + code + text.slice(end));
	return file;
}

/** Format a changed file with the project's prettier settings (longer code can need it). */
export async function formatFile(root: string, file: string): Promise<void> {
	const prettier = await import("prettier");
	const full = path.join(root, file);
	const options = (await prettier.resolveConfig(full)) ?? {};
	const code = fs.readFileSync(full, "utf8");
	fs.writeFileSync(
		full,
		await prettier.format(code, { ...options, filepath: full }),
	);
}

/** The indentation of the line `at` is on, in `text`. */
function lineIndent(text: string, at: number): string {
	const start = text.lastIndexOf("\n", at - 1) + 1;
	return /^[ \t]*/.exec(text.slice(start))![0];
}

/**
 * An entry's code as the review edits it: its lines after the first without the
 * indentation of the line it starts on, unless a line (a template's text) doesn't have it.
 * `indent` puts it back.
 */
export function dedent(
	text: string,
	entry: Entry,
): { code: string; indent: string } {
	const indent = lineIndent(text, entry.location.start);
	const [first, ...rest] = entry.source.split("\n");
	if (
		!indent ||
		!rest.every((l) => l === "" || (l.startsWith(indent) && l !== indent))
	)
		return { code: entry.source, indent: "" };
	return {
		code: [first, ...rest.map((l) => l.slice(indent.length))].join("\n"),
		indent,
	};
}

/** Code `dedent` gave (or as edited) with the indentation of its place put back. */
export function reindent(code: string, indent: string): string {
	const [first, ...rest] = code.split("\n");
	return [first, ...rest.map((l) => (l === "" ? l : indent + l))].join("\n");
}
