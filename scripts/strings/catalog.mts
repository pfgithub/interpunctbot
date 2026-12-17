// The bot's user-facing strings, read out of its English catalogs (src/bot/catalogs.ts and
// each area's strings.en.ts) with the TypeScript compiler. Each entry of a catalog is one
// string to review, named by its key (`autodelete.rule.sentence`): its value's code as
// written, a function's whole code with every text in it (an `if`, plural forms, a list of
// examples). A function or a value the strings file defines beside the catalog, which
// entries use (a sentence several entries share), is one of its own:
// `autodelete@sentenceRest`. A value with no text in it (only code) is none.

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

type Location = {
	/** relative to the repository, with / */
	file: string;
	/** 1-based */
	line: number;
	/** the value's start and end in the file */
	start: number;
	end: number;
};

export type Entry = {
	/** the entry's key: `autodelete.rule.sentence`, or `autodelete@sentenceRest` */
	key: string;
	/** the value's code as written: `(n: number) => plural(n, { … })`, `"Rules"` */
	source: string;
	/** what the code is: a value (an expression), a method or a function declaration */
	kind: "value" | "method" | "function";
	location: Location;
	/** what the catalog's comments say about the entry, outermost first */
	note?: string;
	/** it has no text, only code (readCatalog's `code`): `short: mainPage` */
	code?: true;
};

/** The catalogs file: each area's catalog, by the name the code reads it under. */
const CATALOGS = "src/bot/catalogs.ts";

export type ReadOptions = {
	/** the repository */
	root: string;
	/** a file's contents instead of what is on disk (the review page's unsaved edits) */
	read?: (file: string) => string;
	/** the entries with no text too (`code`), to see which use a function beside the catalog */
	code?: boolean;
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
 * Code as approvals compare it: its tokens, without spaces, comments and a list's last
 * comma, so formatting it again changes nothing.
 */
export function tokensOf(code: string): string {
	const scanner = ts.createScanner(
		ts.ScriptTarget.Latest,
		true,
		ts.LanguageVariant.Standard,
		code,
	);
	const out: string[] = [];
	// for each `{` open: whether it is a template's `${`
	const braces: boolean[] = [];
	for (;;) {
		let t = scanner.scan();
		if (t === ts.SyntaxKind.EndOfFileToken) break;
		if (t === ts.SyntaxKind.CloseBraceToken && braces.at(-1)) {
			braces.pop();
			t = scanner.reScanTemplateToken(false);
		} else if (t === ts.SyntaxKind.CloseBraceToken) braces.pop();
		if (t === ts.SyntaxKind.OpenBraceToken) braces.push(false);
		if (
			t === ts.SyntaxKind.TemplateHead ||
			t === ts.SyntaxKind.TemplateMiddle
		)
			braces.push(true);
		const text = scanner.getTokenText();
		if (/^[)\]}]/.test(text) && out.at(-1) === ",") out.pop();
		out.push(text);
	}
	return out.join(" ");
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

/**
 * The words of an entry's code, without the code: its strings, a template's values as "…",
 * one after another (`"Deletes … from …"`), for where the code itself is too much to read.
 */
export function wordsOf(entry: Pick<Entry, "source" | "kind">): string {
	const code =
		entry.kind === "method" ? `({ ${entry.source} })` : `(${entry.source})`;
	const file = ts.createSourceFile(
		"entry.ts",
		entry.kind === "function" ? entry.source : code,
		ts.ScriptTarget.Latest,
		true,
	);
	return stringsIn(file)
		.map((n) =>
			ts.isTemplateExpression(n)
				? n.head.text +
					n.templateSpans.map((s) => "…" + s.literal.text).join("")
				: n.text,
		)
		.join(" / ");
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
		const add = (
			key: string,
			node: ts.Node,
			kind: Entry["kind"],
			note: string | undefined,
		) => {
			const code = stringsIn(node).length === 0;
			if (code && !opts.code) return;
			const start = node.getStart(source);
			out.push({
				key,
				source: node.getText(source),
				kind,
				location: {
					file,
					line: source.getLineAndCharacterOfPosition(start).line + 1,
					start,
					end: node.getEnd(),
				},
				...(note ? { note } : {}),
				...(code ? { code } : {}),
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
				else if (ts.isPropertyAssignment(p))
					add(
						here,
						p.initializer,
						"value",
						n.join(" › ") || undefined,
					);
				else if (ts.isMethodDeclaration(p))
					add(here, p, "method", n.join(" › ") || undefined);
				// `longText,`: the name only, which is code
				else add(here, p.name, "value", undefined);
			}
		};
		for (const s of source.statements) {
			if (catalog && s.pos <= catalog.pos && catalog.end <= s.end) {
				walk(catalog, area, []);
				continue;
			}
			if (ts.isFunctionDeclaration(s) && s.name)
				add(
					`${area}@${s.name.text}`,
					s,
					"function",
					docComment(s, source),
				);
			if (ts.isVariableStatement(s))
				for (const d of s.declarationList.declarations)
					if (ts.isIdentifier(d.name) && d.initializer)
						add(
							`${area}@${d.name.text}`,
							d.initializer,
							"value",
							docComment(s, source),
						);
		}
	}
	return out;
}
