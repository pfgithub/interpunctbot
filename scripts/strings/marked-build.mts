// The bot built for `npm run strings:record`: the build the tests run (tsconfig.test-build.json,
// into built/), with each string the review covers (extract.mts) wrapped in marks that name
// its place (sim/string-marks.ts). Each string becomes ("<marks>" + string + "<mark>"), so
// the text is unchanged but for the marks, and a message's parts can be traced to the
// strings they came from.

import path from "node:path";
import ts from "typescript";
import { END, marked } from "../../sim/string-marks.ts";
import type { Entry, Location } from "./extract.mts";

/** Every place of every string, numbered in order: the number a mark carries. */
export function placesOf(catalog: Entry[]): { id: string; loc: Location }[] {
	return catalog.flatMap((e) =>
		e.locations.map((loc) => ({ id: e.id, loc })),
	);
}

/** Whether a string here can be an expression of its own (not a key, a type, an import). */
function canWrap(node: ts.Node): boolean {
	const p = node.parent;
	if (!p) return false;
	if (
		ts.isLiteralTypeNode(p) ||
		ts.isImportDeclaration(p) ||
		ts.isExportDeclaration(p) ||
		ts.isExternalModuleReference(p) ||
		ts.isModuleDeclaration(p) ||
		ts.isEnumMember(p) ||
		ts.isCaseClause(p) ||
		ts.isImportTypeNode(p)
	)
		return false;
	if (ts.isElementAccessExpression(p) && p.argumentExpression === node)
		return false;
	if (
		(ts.isPropertyAssignment(p) ||
			ts.isPropertyDeclaration(p) ||
			ts.isMethodDeclaration(p) ||
			ts.isPropertySignature(p) ||
			ts.isEnumMember(p)) &&
		p.name === node
	)
		return false;
	return true;
}

/** A template's text with `open` before it and END after it, its values as they are. */
function markTemplate(
	f: ts.NodeFactory,
	t: ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression,
	open: string,
): ts.TemplateLiteral {
	if (ts.isNoSubstitutionTemplateLiteral(t))
		return f.createNoSubstitutionTemplateLiteral(
			open + t.text + END,
			open + (t.rawText ?? t.text) + END,
		);
	const spans = t.templateSpans;
	return f.createTemplateExpression(
		f.createTemplateHead(open + t.head.text, open + (t.head.rawText ?? "")),
		spans.map((span, i) => {
			const lit = span.literal;
			return f.createTemplateSpan(
				span.expression,
				i < spans.length - 1
					? lit
					: f.createTemplateTail(
							lit.text + END,
							(lit.rawText ?? lit.text) + END,
						),
			);
		}),
	);
}

/**
 * Build the bot with its strings marked, into built/ (over the usual build). Returns the
 * places that couldn't be marked (where the code needs the literal itself).
 */
export function buildMarked(root: string, catalog: Entry[]): Location[] {
	const configFile = path.join(root, "tsconfig.test-build.json");
	const config = ts.getParsedCommandLineOfConfigFile(
		configFile,
		{},
		{
			...ts.sys,
			onUnRecoverableConfigFileDiagnostic: (d) => {
				throw new Error(
					ts.flattenDiagnosticMessageText(d.messageText, "\n"),
				);
			},
		},
	);
	if (!config) throw new Error(`can't read ${configFile}`);
	const places = placesOf(catalog);
	const byKey = new Map(
		places.map((p, i) => [`${p.loc.file}:${p.loc.start}:${p.loc.end}`, i]),
	);
	const done = new Set<number>();

	const transformer: ts.TransformerFactory<ts.SourceFile> = (context) => {
		const f = context.factory;
		return (source) => {
			const file = path
				.relative(root, source.fileName)
				.split(path.sep)
				.join("/");
			if (!file.startsWith("src/bot/")) return source;
			const visit = (node: ts.Node): ts.Node => {
				if (
					ts.isStringLiteral(node) ||
					ts.isNoSubstitutionTemplateLiteral(node) ||
					ts.isTemplateExpression(node)
				) {
					const place = byKey.get(
						`${file}:${node.getStart(source)}:${node.getEnd()}`,
					);
					const inner = ts.visitEachChild(node, visit, context);
					if (place === undefined) return inner;
					const [open = ""] = marked(place, "").split(END);
					// a tagged template (markup`…`) is the tag's: the marks go in its own text
					if (
						ts.isTaggedTemplateExpression(node.parent) &&
						!ts.isStringLiteral(node)
					) {
						done.add(place);
						return markTemplate(
							f,
							inner as
								| ts.NoSubstitutionTemplateLiteral
								| ts.TemplateExpression,
							open,
						);
					}
					if (!canWrap(node)) return inner;
					done.add(place);
					return f.createParenthesizedExpression(
						f.createBinaryExpression(
							f.createBinaryExpression(
								f.createStringLiteral(open),
								ts.SyntaxKind.PlusToken,
								inner,
							),
							ts.SyntaxKind.PlusToken,
							f.createStringLiteral(END),
						),
					);
				}
				return ts.visitEachChild(node, visit, context);
			};
			return ts.visitNode(source, visit) as ts.SourceFile;
		};
	};

	const program = ts.createProgram({
		rootNames: config.fileNames,
		options: config.options,
	});
	const result = program.emit(undefined, undefined, undefined, false, {
		before: [transformer],
	});
	if (result.emitSkipped) throw new Error("the marked build emitted nothing");
	return places.filter((_, i) => !done.has(i)).map((p) => p.loc);
}
