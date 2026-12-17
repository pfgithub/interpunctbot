// Where the bot's code uses each catalog entry, for the string review's examples
// (examples.mts): the code under src/ is read with the TypeScript compiler, and each
// `t.tickets.audit.closed` (or `s.closed` after `const s = t.tickets.audit`) is followed out
// to what it becomes: a field of what is sent (`label:`, `reason:`, `topic:`), an argument
// of another entry (`t.games.result.tieBecause(t.games.result.reasons.boardFull)`), or a
// call (`.ban(…)`). It's read from the code alone, so it can be wrong; the review only uses
// it to choose where to show a string no test sent.

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

/** What an entry's text becomes where the code uses it. */
export type Usage =
	/** the value of a field (`label: …`) or of a variable (`const reason = …`) */
	| { slot: string; file: string }
	/** an argument of a call that isn't of the catalogs: `.ban(id, …)` */
	| { call: string; file: string }
	/** argument `index` of entry `key` */
	| { argOf: string; index: number; file: string }
	/** none of those */
	| { file: string };

/** Calls that give their arguments on as they are, or as text. */
const THROUGH =
	/^(plainOf|markdownOf|plainText|renderedPlain|toText|localize|String|userText|userPlain|userMarkdown|escapedText|docsTextOf|treeText)$/;

/** The files under `dir` (relative to `root`) the bot's code is in, without the catalogs. */
function codeFiles(root: string, dir: string): string[] {
	const out: string[] = [];
	const walk = (d: string) => {
		for (const e of fs.readdirSync(path.join(root, d), {
			withFileTypes: true,
		})) {
			const rel = path.posix.join(d, e.name);
			if (e.isDirectory()) walk(rel);
			else if (
				/\.tsx?$/.test(e.name) &&
				!/^strings\.\w+\.ts$/.test(e.name)
			)
				out.push(rel);
		}
	};
	walk(dir);
	return out;
}

/** The names of `a.b.c` (`["a", "b", "c"]`), or undefined if it isn't only names. */
function chainOf(e: ts.Expression): string[] | undefined {
	if (ts.isIdentifier(e)) return [e.text];
	if (e.kind === ts.SyntaxKind.ThisKeyword) return ["this"];
	if (ts.isPropertyAccessExpression(e)) {
		const left = chainOf(e.expression);
		return left && [...left, e.name.text];
	}
	if (ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e))
		return chainOf(e.expression);
	// `catalogFor(locale).framework.activity`: the call's result, unnamed
	if (ts.isCallExpression(e)) return ["()"];
	return undefined;
}

/** The name a call is known by: `ban` for `ctx.guild.ban(…)`. */
function calleeName(e: ts.Expression): string {
	if (ts.isIdentifier(e)) return e.text;
	if (ts.isPropertyAccessExpression(e)) return e.name.text;
	return "";
}

/** What a field's name says, read as a slot: `label`, `"x-audit-log-reason"`. */
function nameOf(n: ts.PropertyName | ts.BindingName): string {
	if (
		ts.isIdentifier(n) ||
		ts.isStringLiteral(n) ||
		ts.isPrivateIdentifier(n)
	)
		return n.text;
	return "";
}

/**
 * Reads the code's uses of entries `keys` (with their areas' names first: `tickets.topic`),
 * and of the starts of keys the code takes on whole (`t.help.pages.index`, given to a
 * function) or indexes (`t.games.result.reasons[known]`): usesOf gives a key those when
 * it has none of its own.
 */
export function readUsages(
	root: string,
	keys: readonly string[],
): Map<string, Usage[]> {
	const known = new Set(keys);
	/** each key and each start of one (`tickets`, `tickets.audit`) */
	const prefixes = new Set<string>();
	for (const k of keys) {
		const parts = k.split(".");
		for (let i = 1; i <= parts.length; i++)
			prefixes.add(parts.slice(0, i).join("."));
	}
	const areas = new Set(keys.map((k) => k.split(".")[0]!));
	const out = new Map<string, Usage[]>();

	for (const file of codeFiles(root, "src")) {
		const source = ts.createSourceFile(
			file,
			fs.readFileSync(path.join(root, file), "utf8"),
			ts.ScriptTarget.Latest,
			true,
		);
		/** `const v = ctx.t.panels.view`: v → panels.view */
		const aliases = new Map<string, string>();

		/** The key (or start of one) that `names` reach, and how many names that took. */
		const resolve = (
			names: readonly string[],
		): { key: string; used: number } | undefined => {
			const from = (
				start: readonly string[],
				at: number,
			): { key: string; used: number } | undefined => {
				let best: { key: string; used: number } | undefined;
				const parts = [...start];
				for (let i = at; i < names.length; i++) {
					parts.push(names[i]!);
					const k = parts.join(".");
					if (!prefixes.has(k)) break;
					best = { key: k, used: i + 1 };
				}
				return best;
			};
			// an alias, unless the name is used for something else here (`t` is often both)
			const alias = aliases.get(names[0]!);
			const viaAlias = alias ? from(alias.split("."), 1) : undefined;
			if (viaAlias) return viaAlias;
			const at = names.findIndex((n) => areas.has(n));
			return at < 0 ? undefined : from([], at);
		};

		/** What the expression `node` (an entry's text, or a call of it) becomes. */
		const usageAt = (node: ts.Node): Usage => {
			let n = node;
			for (let steps = 0; steps < 12; steps++) {
				const p = n.parent;
				if (!p) break;
				if (ts.isCallExpression(p) && p.expression === n) {
					n = p;
					continue;
				}
				if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
					const callee = p.expression;
					const name = calleeName(callee);
					if (THROUGH.test(name)) {
						n = p;
						continue;
					}
					const chain = chainOf(callee);
					const r = chain && resolve(chain);
					if (r && known.has(r.key) && r.used === chain.length)
						return {
							argOf: r.key,
							index: [...(p.arguments ?? [])].indexOf(
								n as ts.Expression,
							),
							file,
						};
					return { call: name, file };
				}
				if (
					ts.isParenthesizedExpression(p) ||
					ts.isAsExpression(p) ||
					ts.isNonNullExpression(p) ||
					ts.isSatisfiesExpression(p) ||
					ts.isConditionalExpression(p) ||
					ts.isBinaryExpression(p) ||
					ts.isArrowFunction(p) ||
					ts.isSpreadElement(p) ||
					ts.isTemplateSpan(p) ||
					ts.isTemplateExpression(p) ||
					ts.isTaggedTemplateExpression(p) ||
					ts.isArrayLiteralExpression(p) ||
					ts.isAwaitExpression(p)
				) {
					n = p;
					continue;
				}
				if (ts.isPropertyAssignment(p) || ts.isVariableDeclaration(p))
					return { slot: nameOf(p.name), file };
				if (ts.isReturnStatement(p)) {
					// a function returning it: what its name says (`function label()`)
					const fn = ts.findAncestor(
						p,
						(a) =>
							ts.isFunctionDeclaration(a) ||
							ts.isMethodDeclaration(a) ||
							ts.isFunctionExpression(a) ||
							ts.isArrowFunction(a),
					);
					if (
						fn &&
						(ts.isFunctionDeclaration(fn) ||
							ts.isMethodDeclaration(fn)) &&
						fn.name
					)
						return { slot: nameOf(fn.name), file };
					if (fn) {
						n = fn;
						continue;
					}
				}
				break;
			}
			return { file };
		};

		const visit = (node: ts.Node): void => {
			if (
				ts.isVariableDeclaration(node) &&
				ts.isIdentifier(node.name) &&
				node.initializer
			) {
				const chain = chainOf(node.initializer);
				const r = chain && resolve(chain);
				if (r && r.used === chain.length && !known.has(r.key))
					aliases.set(node.name.text, r.key);
			}
			if (
				ts.isPropertyAccessExpression(node) &&
				!(
					ts.isPropertyAccessExpression(node.parent) &&
					node.parent.expression === node
				)
			) {
				const chain = chainOf(node);
				const r = chain && resolve(chain);
				// a key, or a start of keys given on whole or indexed (`reasons[known]`),
				// whose keys without uses of their own take its uses
				if (r && (known.has(r.key) || r.used === chain.length)) {
					const at =
						!known.has(r.key) &&
						ts.isElementAccessExpression(node.parent) &&
						node.parent.expression === node
							? node.parent
							: node;
					const list = out.get(r.key) ?? [];
					list.push(usageAt(at));
					out.set(r.key, list);
				}
			}
			ts.forEachChild(node, visit);
		};
		visit(source);
	}
	return out;
}

/** The uses of `key`, or of the nearest start of it the code uses (readUsages). */
export function usesOf(
	usages: ReadonlyMap<string, readonly Usage[]>,
	key: string,
): readonly Usage[] {
	const parts = key.split(".");
	for (let i = parts.length; i > 1; i--) {
		const u = usages.get(parts.slice(0, i).join("."));
		if (u?.length) return u;
	}
	return [];
}
