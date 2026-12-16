// The bot's user-facing strings, read out of its English catalogs (src/bot/catalogs.ts and
// each area's strings.en.ts) with the TypeScript compiler. A string is one text in a
// catalog entry, named by the entry's key: `autodelete.rule.sentence`. An entry with
// several texts (a function with an `if`, plural forms, an example list) has one string
// for each, numbered in the order of the code: `fun.dice.rolled#2`. A function or a value
// the file defines beside the catalog and its entries use (a sentence that several
// entries share) is a string of its own: `autodelete@sentenceRest`.
//
// A template's values show as `${name}`, with the code of the value as its name
// (`${channel}`, `${s.which}`), or `${…}` when that code is long or has text of its own
// (a nested md`…`, which is a string of its own).

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export type Location = {
	/** relative to the repository, with / */
	file: string;
	/** 1-based */
	line: number;
	/** the literal's own start and end in the file (its quotes or backticks included) */
	start: number;
	end: number;
};

export type Entry = {
	/** the key, and the text's number when the entry has several: `fun.dice.rolled#2` */
	id: string;
	/** the entry's key: `autodelete.rule.sentence`, or `autodelete@sentenceRest` */
	key: string;
	/** the text as the code means it (escapes resolved), with `${name}` for each value */
	text: string;
	/** where the text is: one place, as a list so a place's number can be counted */
	locations: [Location];
	/** what the catalog's comments say about the entry, outermost first */
	note?: string;
};

/** The catalogs file: each area's catalog, by the name the code reads it under. */
const CATALOGS = "src/bot/catalogs.ts";

export type ReadOptions = {
	/** the repository */
	root: string;
	/** a file's contents instead of what is on disk (the review page's unsaved edits) */
	read?: (file: string) => string;
};

type StringNode =
	ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression;

function isStringNode(node: ts.Node): node is StringNode {
	return (
		ts.isStringLiteral(node) ||
		ts.isNoSubstitutionTemplateLiteral(node) ||
		ts.isTemplateExpression(node)
	);
}

/**
 * The name a value of a template shows under: its code, with its spaces collapsed, or
 * `…` when the code is long or has text of its own.
 */
export function slotLabel(expr: ts.Expression, source: ts.SourceFile): string {
	const code = expr.getText(source).replace(/\s+/g, " ");
	if (stringsIn(expr).length > 0 || code.length > 40 || code.includes("}"))
		return "…";
	return code;
}

/** A string literal's or template's text, with `${name}` for each value (slotLabel). */
export function literalText(node: StringNode, source: ts.SourceFile): string {
	if (!ts.isTemplateExpression(node)) return node.text;
	return (
		node.head.text +
		node.templateSpans
			.map(
				(s) =>
					"${" +
					slotLabel(s.expression, source) +
					"}" +
					s.literal.text,
			)
			.join("")
	);
}

/**
 * Whether a string is code rather than text: a type, a `case`, a side of `===`, an
 * index, a locale or an option given to pluralsOf, toLocaleString or Intl, a template
 * of values alone, or empty.
 */
function isCode(node: StringNode): boolean {
	if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
		if (node.text === "") return true;
	// values put one after another, with no words of the template's own
	if (
		ts.isTemplateExpression(node) &&
		!/\S/.test(
			node.head.text +
				node.templateSpans.map((s) => s.literal.text).join(""),
		)
	)
		return true;
	if (inLocaleCall(node)) return true;
	const p = node.parent;
	if (ts.isLiteralTypeNode(p) || ts.isCaseClause(p)) return true;
	if (ts.isElementAccessExpression(p) && p.argumentExpression === node)
		return true;
	if (ts.isBinaryExpression(p)) {
		const k = p.operatorToken.kind;
		return (
			k === ts.SyntaxKind.EqualsEqualsEqualsToken ||
			k === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
			k === ts.SyntaxKind.EqualsEqualsToken ||
			k === ts.SyntaxKind.ExclamationEqualsToken
		);
	}
	return false;
}

/** Calls whose string arguments are locales and options: pluralsOf("en"), toLocaleString. */
const LOCALE_CALLS =
	/^(pluralsOf|toLocaleString|toLocaleDateString|toLocaleTimeString|Intl\..*)$/;

/** Whether `node` is in the arguments of a LOCALE_CALLS call (an option object's too). */
function inLocaleCall(node: ts.Node): boolean {
	for (let n = node; n.parent; n = n.parent) {
		const p = n.parent;
		if (
			(ts.isCallExpression(p) || ts.isNewExpression(p)) &&
			p.arguments?.includes(n as ts.Expression)
		) {
			const callee = p.expression;
			const name = ts.isPropertyAccessExpression(callee)
				? ts.isIdentifier(callee.expression) &&
					callee.expression.text === "Intl"
					? `Intl.${callee.name.text}`
					: callee.name.text
				: ts.isIdentifier(callee)
					? callee.text
					: "";
			return LOCALE_CALLS.test(name);
		}
		if (!ts.isObjectLiteralExpression(p) && !ts.isPropertyAssignment(p))
			return false;
	}
	return false;
}

/** The strings in `node`, in the order of the code: a template before those in its values. */
function stringsIn(node: ts.Node): StringNode[] {
	const out: StringNode[] = [];
	const visit = (n: ts.Node): void => {
		if (isStringNode(n)) {
			if (!isCode(n)) out.push(n);
			if (ts.isTemplateExpression(n))
				for (const s of n.templateSpans) visit(s.expression);
			return;
		}
		ts.forEachChild(n, visit);
	};
	visit(node);
	return out;
}

/** The text of the `/** … *\/` comments right before `node`, one line. */
function docComment(node: ts.Node, source: ts.SourceFile): string | undefined {
	const text = source.getFullText();
	const ranges = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
	const docs = ranges
		.map((r) => text.slice(r.pos, r.end))
		.filter((c) => c.startsWith("/**"))
		.map((c) =>
			c
				.replace(/^\/\*\*|\*\/$/g, "")
				.split("\n")
				.map((l) => l.replace(/^\s*\*\s?/, "").trim())
				.filter(Boolean)
				.join(" "),
		)
		.filter(Boolean);
	return docs.length ? docs.join(" ") : undefined;
}

function propertyName(p: ts.PropertyName): string | undefined {
	if (ts.isIdentifier(p) || ts.isStringLiteral(p) || ts.isNumericLiteral(p))
		return p.text;
	return undefined;
}

/** The object literal of `en = keyedCatalog({ … } satisfies Catalog)`, or of `en = { … }`. */
function objectIn(e: ts.Expression): ts.ObjectLiteralExpression | undefined {
	if (ts.isObjectLiteralExpression(e)) return e;
	if (ts.isCallExpression(e) && e.arguments[0])
		return objectIn(e.arguments[0]);
	if (
		ts.isSatisfiesExpression(e) ||
		ts.isAsExpression(e) ||
		ts.isParenthesizedExpression(e)
	)
		return objectIn(e.expression);
	return undefined;
}

/** The areas of the catalog (CATALOGS): each one's name and strings file, in order. */
function areasOf(
	root: string,
	read: (file: string) => string,
): { area: string; file: string }[] {
	const source = ts.createSourceFile(
		CATALOGS,
		read(CATALOGS),
		ts.ScriptTarget.Latest,
		true,
	);
	const fromModule = new Map<string, string>();
	let order: string[] = [];
	for (const s of source.statements) {
		if (
			ts.isImportDeclaration(s) &&
			ts.isStringLiteral(s.moduleSpecifier) &&
			s.importClause?.namedBindings &&
			ts.isNamedImports(s.importClause.namedBindings)
		) {
			const module = s.moduleSpecifier.text;
			for (const el of s.importClause.namedBindings.elements)
				if ((el.propertyName ?? el.name).text.match(/^(en|stringsEn)$/))
					fromModule.set(el.name.text, module);
		}
		if (ts.isVariableStatement(s))
			for (const d of s.declarationList.declarations)
				if (ts.isIdentifier(d.name) && d.name.text === "en") {
					const areas = d.initializer && objectIn(d.initializer);
					if (areas)
						order = areas.properties.flatMap((p) =>
							ts.isShorthandPropertyAssignment(p)
								? [p.name.text]
								: [],
						);
				}
	}
	const dir = path.posix.dirname(CATALOGS);
	return order.flatMap((area) => {
		const module = fromModule.get(area);
		if (!module) return [];
		const base = path.posix.join(dir, module);
		const file = [`${base}.ts`, `${base}/strings.en.ts`].find((f) =>
			fs.existsSync(path.join(root, f)),
		);
		return file ? [{ area, file }] : [];
	});
}

/** The object given to defineCatalog in a strings file. */
function catalogObject(
	source: ts.SourceFile,
): ts.ObjectLiteralExpression | undefined {
	let found: ts.ObjectLiteralExpression | undefined;
	const visit = (n: ts.Node): void => {
		if (found) return;
		if (
			ts.isCallExpression(n) &&
			ts.isIdentifier(n.expression) &&
			n.expression.text === "defineCatalog" &&
			n.arguments[0] &&
			ts.isObjectLiteralExpression(n.arguments[0])
		) {
			found = n.arguments[0];
			return;
		}
		ts.forEachChild(n, visit);
	};
	visit(source);
	return found;
}

/** Every string of the bot's English catalog, area by area, in the order of the code. */
export function readCatalog(opts: ReadOptions): Entry[] {
	const read =
		opts.read ??
		((f: string) => fs.readFileSync(path.join(opts.root, f), "utf8"));
	const out: Entry[] = [];
	for (const { area, file } of areasOf(opts.root, read)) {
		const source = ts.createSourceFile(
			file,
			read(file),
			ts.ScriptTarget.Latest,
			true,
		);
		const add = (key: string, node: ts.Node, note: string | undefined) => {
			const strings = stringsIn(node);
			strings.forEach((s, i) => {
				const start = s.getStart(source);
				out.push({
					id: strings.length > 1 ? `${key}#${i + 1}` : key,
					key,
					text: literalText(s, source),
					locations: [
						{
							file,
							line:
								source.getLineAndCharacterOfPosition(start)
									.line + 1,
							start,
							end: s.getEnd(),
						},
					],
					...(note ? { note } : {}),
				});
			});
		};
		const catalog = catalogObject(source);
		const walk = (
			obj: ts.ObjectLiteralExpression,
			key: string,
			notes: string[],
		) => {
			for (const p of obj.properties) {
				const name =
					(ts.isPropertyAssignment(p) ||
						ts.isMethodDeclaration(p) ||
						ts.isShorthandPropertyAssignment(p)) &&
					propertyName(p.name);
				if (!name) continue;
				const here = `${key}.${name}`;
				const doc = docComment(p, source);
				const n = doc ? [...notes, doc] : notes;
				if (
					ts.isPropertyAssignment(p) &&
					ts.isObjectLiteralExpression(p.initializer)
				)
					walk(p.initializer, here, n);
				else if (!ts.isShorthandPropertyAssignment(p))
					add(
						here,
						ts.isPropertyAssignment(p) ? p.initializer : p,
						n.join(" › ") || undefined,
					);
			}
		};
		for (const s of source.statements) {
			if (catalog && s.pos <= catalog.pos && catalog.end <= s.end) {
				walk(catalog, area, []);
				continue;
			}
			if (ts.isFunctionDeclaration(s) && s.name)
				add(`${area}@${s.name.text}`, s, docComment(s, source));
			if (ts.isVariableStatement(s))
				for (const d of s.declarationList.declarations)
					if (ts.isIdentifier(d.name) && d.initializer)
						add(
							`${area}@${d.name.text}`,
							d.initializer,
							docComment(s, source),
						);
		}
	}
	return out;
}
