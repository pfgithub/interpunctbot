// Calling the catalogs' entries again as their code is written now, for the string review:
// a recorded text's tree has each catalog text under its key, with what its function was
// given (an `entry` node, its `args`), so the review can put in its place what the entry
// gives now, its code edited or not. The strings files are run here, from their TypeScript,
// each with the framework code it imports (run once, shared by all of them), so a Text an
// edited entry makes is the same kind of Text the recording's arguments become again.

import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import {
	rebind,
	render,
	type EntryArg,
	type TextNode,
} from "../../src/bot/framework/text-tree.ts";

type Module = { exports: Record<string, unknown> };

/** What the review needs of the framework, as the strings files see it. */
type Framework = {
	keyedCatalog: <T extends object>(catalog: T) => T;
	Plain: new (node: TextNode) => { node: TextNode };
	Text: new (node: TextNode) => { node: TextNode };
};

/** A Text's or a Plain's tree; undefined for anything else. */
function nodeOf(v: unknown, fw: Framework): TextNode | undefined {
	return v instanceof fw.Text || v instanceof fw.Plain ? v.node : undefined;
}

/** Runs the repository's TypeScript (CommonJS, as the build makes it) with some files' code given. */
export class Evaluator {
	private cache = new Map<string, Module>();
	constructor(private readonly root: string) {}

	/** The file `from`'s `spec` resolves to: a .ts file of the repository, or a package. */
	private resolve(spec: string, from: string): string {
		if (!spec.startsWith(".")) return spec;
		const base = path.resolve(path.dirname(from), spec);
		for (const f of [base, `${base}.ts`, path.join(base, "index.ts")])
			if (f.endsWith(".ts") && fs.existsSync(f)) return f;
		throw new Error(`can't find ${spec} from ${from}`);
	}

	/** Run `file` with `code` (its TypeScript), its imports from the cache. */
	private run(file: string, code: string): Module {
		const js = ts.transpileModule(code, {
			fileName: file,
			compilerOptions: {
				module: ts.ModuleKind.CommonJS,
				target: ts.ScriptTarget.ES2022,
				esModuleInterop: true,
			},
		}).outputText;
		const module: Module = { exports: {} };
		const packages = createRequire(file);
		const req = (spec: string): unknown => {
			const to = this.resolve(spec, file);
			return to.endsWith(".ts") ? this.load(to).exports : packages(to);
		};
		const fn = vm.runInThisContext(
			`(function (exports, require, module, __filename, __dirname) {${js}\n})`,
			{ filename: file },
		) as (...a: unknown[]) => void;
		fn(module.exports, req, module, file, path.dirname(file));
		return module;
	}

	/** `file` (absolute) as it is on disk, run once. */
	private load(file: string): Module {
		let m = this.cache.get(file);
		if (!m) {
			// in the cache before it runs, for imports that go round in a circle
			m = { exports: {} };
			this.cache.set(file, m);
			const ran = this.run(file, fs.readFileSync(file, "utf8"));
			Object.assign(m.exports, ran.exports);
		}
		return m;
	}

	private framework(): Framework {
		const i18n = this.load(
			path.join(this.root, "src/bot/framework/i18n.ts"),
		).exports;
		const markup = this.load(
			path.join(this.root, "src/bot/framework/markup.ts"),
		).exports;
		return {
			keyedCatalog: i18n.keyedCatalog as Framework["keyedCatalog"],
			Plain: i18n.Plain as Framework["Plain"],
			Text: markup.Text as Framework["Text"],
		};
	}

	/** The last catalog made of each strings file, with the code it was made of. */
	private catalogs = new Map<string, { code: string; catalog: unknown }>();

	/**
	 * Area `area`'s catalog, keyed (each text in an entry node), from its strings file
	 * `file` (relative) when its code is `code`. Throws what running it throws.
	 */
	catalog(area: string, file: string, code: string): unknown {
		const last = this.catalogs.get(file);
		if (last?.code === code) return last.catalog;
		const en = this.run(path.join(this.root, file), code).exports.en;
		if (typeof en !== "object" || en == null)
			throw new Error(`${file} exports no catalog (en)`);
		const catalog = (
			this.framework().keyedCatalog({ [area]: en }) as never
		)[area];
		this.catalogs.set(file, { code, catalog });
		return catalog;
	}

	/**
	 * `tree` with each entry in it given again by `catalogs` (by area): what the entry is
	 * now, called with what it was given then. An entry that can't be given again (its key
	 * is gone, an argument can't be made again, its code throws) stays as recorded.
	 */
	rebuild(
		tree: TextNode,
		catalogs: (area: string) => unknown,
	): { tree: TextNode; problems: string[] } {
		const fw = this.framework();
		const problems: string[] = [];
		const argOf = (a: EntryArg): unknown => {
			if (typeof a !== "object" || a == null) return a;
			if ("undefined" in a) return undefined;
			if ("text" in a) return new fw.Text(walk(a.text));
			if ("plain" in a) return new fw.Plain(walk(a.plain));
			if ("date" in a) return new Date(a.date);
			if ("list" in a) return a.list.map(argOf);
			if ("object" in a)
				return Object.fromEntries(
					a.object.map(([k, v]) => [k, argOf(v)]),
				);
			throw new Error(
				`it was given ${a.opaque}, which can't be made again`,
			);
		};
		const again = (
			n: Extract<TextNode, { k: "entry" }>,
		): TextNode | undefined => {
			const [area, ...keys] = n.key.split(".");
			let v = catalogs(area!);
			const args = (n.args ?? []).map(argOf);
			// the code's value at the key: called, and its item taken (`item`), where
			// it is a function or a list, as keyedCatalog went through it
			const items = [...(n.items ?? [])];
			const open = () => {
				for (;;) {
					if (typeof v === "function")
						v = (v as (...a: unknown[]) => unknown)(...args);
					else if (Array.isArray(v)) v = v[items.shift() ?? 0];
					else return;
				}
			};
			for (const k of keys) {
				open();
				v =
					typeof v === "object" && v != null && Object.hasOwn(v, k)
						? // eslint-disable-next-line local/no-proto-key-lookup -- checked with Object.hasOwn
							(v as Record<string, unknown>)[k]
						: undefined;
			}
			open();
			const node = nodeOf(v, fw);
			if (!node) throw new Error("it gives no text now");
			const out = rebind(node, n);
			// what it was given stays with it, so it can be made again from this tree
			return out.k === "entry" && out.key === n.key
				? {
						...out,
						...(n.args ? { args: n.args } : {}),
						...(n.items ? { items: n.items } : {}),
					}
				: out;
		};
		const walk = (n: TextNode): TextNode => {
			if (n.k === "entry") {
				try {
					const now = again(n);
					if (now) return now;
				} catch (e) {
					problems.push(
						`${n.key}: ${e instanceof Error ? e.message : String(e)}`,
					);
				}
				return { ...n, node: walk(n.node) };
			}
			return mapChildren(n, walk);
		};
		return { tree: walk(tree), problems };
	}
}

/** `n` with `fn` of each node right under it; a `rendered` text whose source changed is its source. */
function mapChildren(n: TextNode, fn: (n: TextNode) => TextNode): TextNode {
	switch (n.k) {
		case "str":
		case "slot":
			return n;
		case "piece":
			return { ...n, values: n.values.map(fn) };
		case "seq":
			return { ...n, nodes: n.nodes.map(fn) };
		case "bound":
			return { ...n, values: n.values.map(fn), out: fn(n.out) };
		case "rendered": {
			const node = fn(n.node);
			// what made `s` from its source is unknown here: the new source as it is
			return render(node) === render(n.node) ? n : node;
		}
		default:
			return { ...n, node: fn(n.node) };
	}
}
