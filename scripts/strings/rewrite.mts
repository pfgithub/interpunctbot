// Writing a string's new text back into the code: every place the string is, as the same
// kind of literal it was (quotes or a template), with a template's `${…}` parts kept in
// order where the new text has its `{}`.

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { type Entry, type Location, literalText } from "./extract.mts";

/** `text` as the inside of a string in `quote` quotes. */
function quoted(text: string, quote: string): string {
	let out = "";
	for (const ch of text) {
		if (ch === "\\") out += "\\\\";
		else if (ch === quote) out += "\\" + quote;
		else if (ch === "\n") out += "\\n";
		else if (ch === "\r") out += "\\r";
		else if (ch === "\t") out += "\\t";
		else if (ch < " " || ch === " " || ch === " ")
			out += `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`;
		else out += ch;
	}
	return out;
}

/** `text` as a piece of a template; newlines as they were written (`\n` or a real one). */
function templatePiece(text: string, realNewlines: boolean): string {
	let out = "";
	for (const ch of text) {
		if (ch === "\\") out += "\\\\";
		else if (ch === "`") out += "\\`";
		else if (ch === "\n") out += realNewlines ? "\n" : "\\n";
		else if (ch === "\r") out += "\\r";
		else if (ch === "\t") out += "\\t";
		else if (ch < " ")
			out += `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`;
		else out += ch;
	}
	// a `$` right before `{` would start a substitution
	return out.replace(/\$\{/g, "\\${");
}

/**
 * The code of a literal with `text` in place of `node`'s. A template needs as many `{}` as
 * it has `${…}`; a string or a template without substitutions takes `{}` as text.
 */
function literalWith(
	node:
		| ts.StringLiteral
		| ts.NoSubstitutionTemplateLiteral
		| ts.TemplateExpression,
	source: ts.SourceFile,
	text: string,
): string {
	const code = node.getText(source);
	if (ts.isStringLiteral(node)) {
		const q = code[0]!;
		return q + quoted(text, q) + q;
	}
	const real = code.includes("\n");
	if (ts.isNoSubstitutionTemplateLiteral(node))
		return "`" + templatePiece(text, real) + "`";
	const pieces = text.split("{}");
	const spans = node.templateSpans;
	if (pieces.length !== spans.length + 1)
		throw new Error(
			`the text needs ${spans.length} {} (one for each value: ${spans.map((s) => s.expression.getText(source)).join(", ")}); it has ${pieces.length - 1}`,
		);
	return (
		"`" +
		pieces
			.map(
				(p, i) =>
					templatePiece(p, real) +
					(i < spans.length
						? "${" + spans[i]!.expression.getText(source) + "}"
						: ""),
			)
			.join("") +
		"`"
	);
}

/** The string literal that starts at `loc` in `source`, if it is still there. */
function literalAt(
	source: ts.SourceFile,
	loc: Location,
):
	| ts.StringLiteral
	| ts.NoSubstitutionTemplateLiteral
	| ts.TemplateExpression
	| undefined {
	let found:
		| ts.StringLiteral
		| ts.NoSubstitutionTemplateLiteral
		| ts.TemplateExpression
		| undefined;
	const visit = (node: ts.Node): void => {
		if (
			found ||
			node.getEnd() < loc.start ||
			node.getStart(source) > loc.start
		)
			return;
		if (
			node.getStart(source) === loc.start &&
			node.getEnd() === loc.end &&
			(ts.isStringLiteral(node) ||
				ts.isNoSubstitutionTemplateLiteral(node) ||
				ts.isTemplateExpression(node))
		) {
			found = node;
			return;
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return found;
}

/**
 * Put `text` in place of `entry`'s text everywhere it is in the code. Returns the files
 * it changed (relative). Throws, changing nothing, if a place no longer holds the entry's
 * text (the file changed since it was read) or the text doesn't fit a template.
 */
export function rewrite(root: string, entry: Entry, text: string): string[] {
	const byFile = new Map<string, Location[]>();
	for (const l of entry.locations)
		byFile.set(l.file, [...(byFile.get(l.file) ?? []), l]);
	const out = new Map<string, string>();
	for (const [file, locs] of byFile) {
		let code = fs.readFileSync(path.join(root, file), "utf8");
		const source = ts.createSourceFile(
			file,
			code,
			ts.ScriptTarget.Latest,
			true,
		);
		// from the end, so the earlier places' offsets still hold
		for (const loc of [...locs].sort((a, b) => b.start - a.start)) {
			const node = literalAt(source, loc);
			if (!node || literalText(node) !== entry.text)
				throw new Error(
					`${file}:${loc.line} changed while it was being saved: try again`,
				);
			code =
				code.slice(0, loc.start) +
				literalWith(node, source, text) +
				code.slice(loc.end);
		}
		out.set(file, code);
	}
	for (const [file, code] of out)
		fs.writeFileSync(path.join(root, file), code);
	return [...out.keys()];
}

/** Format changed files with the project's prettier settings (a longer text can need it). */
export async function formatFiles(
	root: string,
	files: string[],
): Promise<void> {
	const prettier = await import("prettier");
	for (const file of files) {
		const full = path.join(root, file);
		const options = (await prettier.resolveConfig(full)) ?? {};
		const code = fs.readFileSync(full, "utf8");
		fs.writeFileSync(
			full,
			await prettier.format(code, { ...options, filepath: full }),
		);
	}
}
