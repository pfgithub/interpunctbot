// The bot's user-facing strings, read out of src/bot with the TypeScript compiler: every
// string literal and template in the bot's code that reads as text a Discord user sees.
// Help entries (docs pages, a command's extended description and examples, the help
// renderer) and the website generator are left out; a command's `docs.description` stays
// in, because it is also the slash command's description.
//
// A template's `${…}` parts become `{}`. An entry is one text: the same text in two places
// is one entry with two locations, and changing a word makes it another entry.

import crypto from "node:crypto";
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
	/** what the literal is given to: `fail()`, `label:`, … (empty when nothing says) */
	where: string;
};

export type Entry = {
	id: string;
	/** the text as the code means it (escapes resolved), with `{}` for each `${…}` */
	text: string;
	locations: Location[];
};

/** Files and folders under src/bot whose strings aren't extracted, and why. */
const SKIPPED_PATHS: [RegExp, string][] = [
	[/^src\/bot\/framework\/docs\//, "the help renderer and docs markup"],
	[/^src\/bot\/features\/[^/]+\/docs\.ts$/, "a feature's help pages"],
	[/^src\/bot\/features\/help\/(catalog|pages|arg-pages)\.ts$/, "help pages"],
	[/^src\/bot\/site\//, "the website generator"],
];

/** Properties whose whole value is help text (inside a command's `docs`, or a docs page). */
const HELP_PROPERTIES = new Set([
	"extendedDescription",
	"examples",
	"summary",
	"short",
	"path",
	"page",
	"usage",
]);

/** Calls that make a help page out of their arguments. */
const HELP_CALLS = new Set(["docsPage", "errorPage", "hiddenDocs"]);

/** Properties whose string value is shown in Discord even when it is a single word. */
const UI_PROPERTIES = new Set([
	"label",
	"placeholder",
	"title",
	"description",
	"content",
	"text",
	"name",
	"footer",
	"header",
	"heading",
	"value",
	"prompt",
	"question",
]);

/** Calls whose string arguments are shown in Discord even when a single word. */
const TEXT_CALLS = new Set([
	"raw",
	"fail",
	"reply",
	"ephemeral",
	"toText",
	"markup",
	"usageFail",
	"UserError",
	"ArgError",
	"button",
	"textBlock",
	"heading",
]);

/** Calls whose string arguments never reach Discord: logs, lookups, queries, metrics. */
const INTERNAL_CALLS: RegExp[] = [
	/^console\.\w+$/,
	// log.warn, guildLog.error, this.log.info
	/(^|\.)\w*([lL]og|[lL]ogger)\.\w+$/,
	/^(require|assert\w*|Symbol|BigInt|Number|parseInt|parseFloat|RegExp|setTimeout|setInterval|runInBackground|route|logger)$/,
	/^(path|fs|JSON|Object|Reflect|process|crypto)\.\w+$/,
	/\.(includes|startsWith|endsWith|split|replace|replaceAll|indexOf|lastIndexOf|match|matchAll|search|test|exec|get|has|delete|padStart|padEnd|localeCompare|on|once|emit|addEventListener|call)$/,
	// knex
	/\.(where\w*|orWhere\w*|andWhere\w*|orderBy|select|insert|update|table|from|into|column|onConflict|merge|returning|increment|decrement|count|first|pluck|groupBy|having|del|truncate|raw)$/,
	// metrics
	/\.(labels|inc|dec|observe|startTimer)$/,
];

/** Calls whose argument at these positions is a command's name, not text. */
const COMMAND_NAME_ARGS = new Map<string, number[]>([
	["removed", [0]],
	["retired", [0]],
	["moved", [0]],
	["renamed", [0, 1]],
	["notice", [0]],
	["typedCommand", [1]],
	["slashMention", [0]],
]);

/** Calls whose object argument's `name:` is a command's or feature's name, not text. */
const NAMED_DEFINITIONS = new Set([
	"command",
	"slashGroup",
	"feature",
	"messageCommand",
]);

/** Properties that never hold text. */
const ID_PROPERTIES = new Set([
	"aliases",
	"id",
	"prefix",
	"path",
	"customId",
	"custom_id",
	"route",
	"url",
	"slash",
	"emoji",
	"image",
	"key",
	"kind",
	"type",
	"style",
	"tone",
]);

/** An HTTP route, like the REST calls' "GET /channels/:channel". */
const ROUTE = /^(GET|POST|PUT|PATCH|DELETE) \//;
/** One token in capitals, like an old game's "FIRE" or "SHIP,". */
const CAPS_TOKEN = /^[\p{Lu}\d_,.:]+$/u;

/** User-facing error classes: other `new …Error()` are for the logs. */
const USER_ERRORS = new Set(["UserError", "ArgError"]);

/** Two words with letters, or a sentence's punctuation after a word. */
const PROSE = /\p{L}[^\s]*\s+[^\s]*\p{L}|\p{L}[.!?:…]$/u;
/** One capitalized word, like a button's "Cancel" (not CamelCase identifiers). */
const CAPITALIZED_WORD = /^\p{Lu}\p{Ll}+[.!?…]?$/u;
/** Ids, keys, routes and paths: lowercase without spaces. */
const IDENTIFIER = /^[\p{Ll}\d_:./#@{}-]*$/u;

function isUiProperty(name: string): boolean {
	return UI_PROPERTIES.has(name);
}

/** The name a call or `new` is made with, like `fail`, `ctx.reply` or `log.warn`. */
function calleeName(e: ts.Expression): string {
	if (ts.isIdentifier(e)) return e.text;
	if (ts.isPropertyAccessExpression(e))
		return `${calleeName(e.expression)}.${e.name.text}`;
	if (ts.isCallExpression(e)) return `${calleeName(e.expression)}()`;
	if (e.kind === ts.SyntaxKind.ThisKeyword) return "this";
	return "?";
}

function lastName(name: string): string {
	return name.slice(name.lastIndexOf(".") + 1);
}

function propertyName(p: ts.PropertyName): string | undefined {
	if (ts.isIdentifier(p) || ts.isStringLiteral(p)) return p.text;
	return undefined;
}

/** A string literal's or template's text, with `{}` for each substitution. */
export function literalText(
	node:
		| ts.StringLiteral
		| ts.NoSubstitutionTemplateLiteral
		| ts.TemplateExpression,
): string {
	if (!ts.isTemplateExpression(node)) return node.text;
	return (
		node.head.text +
		node.templateSpans.map((s) => "{}" + s.literal.text).join("")
	);
}

export function entryId(text: string): string {
	return crypto.createHash("sha256").update(text).digest("hex").slice(0, 12);
}

type Verdict = { skip: true } | { skip: false; where: string; strong: boolean };

/**
 * Whether a literal is user text, from where it sits: skipped where it can't reach a user
 * (an import, a comparison, a log line, help text), and `strong` where its place says it is
 * user text (a `fail()` argument, a `label:`) whatever it looks like.
 */
function placeOf(node: ts.Node): Verdict {
	let child: ts.Node = node;
	let parent = node.parent;
	// through what passes a value along unchanged
	while (
		ts.isParenthesizedExpression(parent) ||
		ts.isConditionalExpression(parent) ||
		ts.isAsExpression(parent) ||
		ts.isSatisfiesExpression(parent) ||
		ts.isNonNullExpression(parent) ||
		(ts.isBinaryExpression(parent) &&
			(parent.operatorToken.kind === ts.SyntaxKind.PlusToken ||
				parent.operatorToken.kind ===
					ts.SyntaxKind.QuestionQuestionToken ||
				parent.operatorToken.kind === ts.SyntaxKind.BarBarToken)) ||
		ts.isTemplateSpan(parent) ||
		ts.isTemplateExpression(parent) ||
		ts.isArrayLiteralExpression(parent)
	) {
		if (ts.isConditionalExpression(parent) && parent.condition === child)
			return { skip: true };
		child = parent;
		parent = parent.parent;
	}
	if (
		ts.isImportDeclaration(parent) ||
		ts.isExportDeclaration(parent) ||
		ts.isExternalModuleReference(parent) ||
		ts.isImportTypeNode(parent) ||
		ts.isLiteralTypeNode(parent) ||
		ts.isCaseClause(parent) ||
		ts.isElementAccessExpression(parent) ||
		ts.isEnumMember(parent) ||
		ts.isComputedPropertyName(parent) ||
		(ts.isPropertyAssignment(parent) && parent.name === child) ||
		ts.isTypeOfExpression(parent)
	)
		return { skip: true };
	if (ts.isBinaryExpression(parent)) {
		const k = parent.operatorToken.kind;
		if (
			k === ts.SyntaxKind.EqualsEqualsEqualsToken ||
			k === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
			k === ts.SyntaxKind.EqualsEqualsToken ||
			k === ts.SyntaxKind.ExclamationEqualsToken ||
			k === ts.SyntaxKind.InKeyword ||
			k === ts.SyntaxKind.InstanceOfKeyword
		)
			return { skip: true };
	}
	if (ts.isTaggedTemplateExpression(parent)) {
		const tag = calleeName(parent.tag);
		if (lastName(tag) === "markup")
			return { skip: false, where: "markup``", strong: true };
		return { skip: true };
	}
	if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
		if (parent.expression === child) return { skip: true };
		const name = calleeName(parent.expression);
		const last = lastName(name);
		if (
			ts.isNewExpression(parent) &&
			/Error$/.test(last) &&
			!USER_ERRORS.has(last)
		)
			return { skip: true };
		if (INTERNAL_CALLS.some((re) => re.test(name))) return { skip: true };
		const index = parent.arguments?.indexOf(child as ts.Expression) ?? -1;
		if (COMMAND_NAME_ARGS.get(last)?.includes(index)) return { skip: true };
		return {
			skip: false,
			where: `${last}()`,
			strong: TEXT_CALLS.has(last),
		};
	}
	if (ts.isPropertyAssignment(parent)) {
		const name = propertyName(parent.name);
		if (name === undefined)
			return { skip: false, where: "", strong: false };
		if (ID_PROPERTIES.has(name)) return { skip: true };
		if (name === "name" && definedBy(parent.parent)) return { skip: true };
		return { skip: false, where: `${name}:`, strong: isUiProperty(name) };
	}
	if (ts.isThrowStatement(parent)) return { skip: true };
	return { skip: false, where: "", strong: false };
}

/** Whether an object literal is a command's or feature's definition (its `name` is an id). */
function definedBy(object: ts.Node): boolean {
	const call = object.parent;
	return (
		ts.isObjectLiteralExpression(object) &&
		ts.isCallExpression(call) &&
		NAMED_DEFINITIONS.has(lastName(calleeName(call.expression)))
	);
}

/** Inside help text: a command's `docs: { … }` (but its `description`), or a help property. */
function inHelpText(node: ts.Node): boolean {
	let child: ts.Node = node;
	for (let p = node.parent; p; child = p, p = p.parent) {
		if (
			ts.isCallExpression(p) &&
			HELP_CALLS.has(lastName(calleeName(p.expression)))
		)
			return true;
		if (!ts.isPropertyAssignment(p) || p.initializer !== child) continue;
		const name = propertyName(p.name);
		if (name !== undefined && HELP_PROPERTIES.has(name)) return true;
		if (name === "docs") {
			// a docs object's own `description` is the slash command's description
			return !(
				ts.isPropertyAssignment(node.parent) &&
				propertyName(node.parent.name) === "description" &&
				node.parent.parent.parent === p
			);
		}
	}
	return false;
}

/** Whether a literal's text reads as text for a person (not an id, key or path). */
function looksLikeText(text: string, strong: boolean): boolean {
	const t = text.replace(/\{\}/g, " ").trim();
	if (!/\p{L}/u.test(t)) return false;
	if (/^https?:\/\/\S*$/.test(t) || ROUTE.test(t) || CAPS_TOKEN.test(t))
		return false;
	// an id or path with values in it ("/arg/{}/not-found") is one word
	const id = IDENTIFIER.test(text.replace(/\{\}/g, "x").trim());
	if (strong) return !id;
	if (id) return false;
	return PROSE.test(t) || CAPITALIZED_WORD.test(t);
}

export type ExtractOptions = {
	/** the repository */
	root: string;
	/** files to read instead of every .ts file under src/bot (relative paths) */
	files?: string[];
	/** a file's contents instead of what is on disk (the review page's unsaved edits) */
	read?: (file: string) => string;
};

/** The .ts files under src/bot, relative to the repository, sorted. */
function botFiles(root: string): string[] {
	const out: string[] = [];
	const walk = (dir: string) => {
		for (const e of fs.readdirSync(path.join(root, dir), {
			withFileTypes: true,
		})) {
			const rel = `${dir}/${e.name}`;
			if (e.isDirectory()) walk(rel);
			else if (e.name.endsWith(".ts") && !e.name.endsWith(".d.ts"))
				out.push(rel);
		}
	};
	walk("src/bot");
	return out.sort();
}

/** Why a file's strings aren't extracted, or undefined if they are. */
function skippedBecause(file: string): string | undefined {
	return SKIPPED_PATHS.find(([re]) => re.test(file))?.[1];
}

type StringNode =
	ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression;

function isStringNode(node: ts.Node): node is StringNode {
	return (
		ts.isStringLiteral(node) ||
		ts.isNoSubstitutionTemplateLiteral(node) ||
		ts.isTemplateExpression(node)
	);
}

/** Every string literal and template in a file, outer templates before their parts. */
function stringsOf(source: ts.SourceFile): StringNode[] {
	const out: StringNode[] = [];
	const visit = (node: ts.Node): void => {
		if (isStringNode(node)) {
			out.push(node);
			// a template's substitutions can hold strings of their own
			if (ts.isTemplateExpression(node))
				for (const s of node.templateSpans) visit(s.expression);
			return;
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return out;
}

/**
 * Whether a string is a value the code compares against (a type's literal, a `case`, one
 * side of `===`): such a string elsewhere in the file is a code like `"too large"`, not text.
 */
function isComparedValue(node: StringNode): boolean {
	const p = node.parent;
	if (ts.isLiteralTypeNode(p) || ts.isCaseClause(p)) return true;
	if (!ts.isBinaryExpression(p)) return false;
	const k = p.operatorToken.kind;
	return (
		k === ts.SyntaxKind.EqualsEqualsEqualsToken ||
		k === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
		k === ts.SyntaxKind.EqualsEqualsToken ||
		k === ts.SyntaxKind.ExclamationEqualsToken
	);
}

/**
 * A command's name, as a definition (`command({ name, aliases })`) or a call that takes
 * one (`removed("autodelete add", …)`) gives it.
 */
function commandNameIn(node: StringNode): boolean {
	let p: ts.Node = node.parent;
	if (ts.isArrayLiteralExpression(p)) p = p.parent;
	if (ts.isPropertyAssignment(p)) {
		const name = propertyName(p.name);
		return (name === "name" || name === "aliases") && definedBy(p.parent);
	}
	if (ts.isCallExpression(p)) {
		const index = p.arguments.indexOf(node);
		return (
			COMMAND_NAME_ARGS.get(lastName(calleeName(p.expression)))?.includes(
				index,
			) ?? false
		);
	}
	return false;
}

/** A slash group's name (`slashGroup("msgs", …)`): its commands' names start with it. */
function slashGroupName(node: StringNode): boolean {
	const p = node.parent;
	return (
		ts.isCallExpression(p) &&
		p.arguments[0] === node &&
		lastName(calleeName(p.expression)) === "slashGroup"
	);
}

/** Lowercase words, like a command's name ("ticket ping", "lists [add/edit/remove]"). */
const COMMAND_LIKE = /^[a-z][a-z0-9]*( [a-zA-Z0-9[\]/]+){0,3}$/;

/** Every user-facing string in the bot, in the order of the files and of the code in them. */
export function extract(opts: ExtractOptions): Entry[] {
	const read =
		opts.read ??
		((f: string) => fs.readFileSync(path.join(opts.root, f), "utf8"));
	const files = (opts.files ?? botFiles(opts.root))
		.filter((f) => !skippedBecause(f))
		.map((file) => {
			const source = ts.createSourceFile(
				file,
				read(file),
				ts.ScriptTarget.Latest,
				true,
			);
			return { file, source, strings: stringsOf(source) };
		});

	// first the words commands start with, from every file: a list of command names in
	// another file ("ticket ping", mapped to a notice) is names too
	const commandWords = new Set<string>();
	for (const { strings } of files)
		for (const node of strings)
			if (commandNameIn(node) || slashGroupName(node))
				commandWords.add(literalText(node).split(" ")[0]!);
	const isCommandName = (text: string) =>
		COMMAND_LIKE.test(text) && commandWords.has(text.split(" ")[0]!);

	const byId = new Map<string, Entry>();
	for (const { file, source, strings } of files) {
		const compared = new Set(
			strings.filter(isComparedValue).map((n) => literalText(n)),
		);
		for (const node of strings) {
			const text = literalText(node);
			if (compared.has(text) || isCommandName(text)) continue;
			const place = placeOf(node);
			if (place.skip || inHelpText(node)) continue;
			if (!looksLikeText(text, place.strong)) continue;
			const start = node.getStart(source);
			const loc: Location = {
				file,
				line: source.getLineAndCharacterOfPosition(start).line + 1,
				start,
				end: node.getEnd(),
				where: place.where,
			};
			const id = entryId(text);
			const entry = byId.get(id);
			if (entry) entry.locations.push(loc);
			else byId.set(id, { id, text, locations: [loc] });
		}
	}
	return [...byId.values()];
}
