// The import rules of src/ (npm run lint runs this):
//   1. No import cycles. Only imports that load a module count: `import type` and
//      `export type … from` don't, and neither does a dynamic import().
//   2. src/lib/ is small helpers that know nothing of the bot or the database: it imports
//      only src/lib/, src/env.ts and src/observability/log.ts.
//   3. A feature (src/bot/features/<name>/) uses another feature only through that
//      feature's index.ts or one of the modules PUBLIC lists below (SEES_INTERNALS: the
//      features that may import any).
//   4. src/bot is in layers, each importing only its own and the ones below it (types too):
//      the rest of src/ (lib, db, observability, jobs, transport, …), which imports nothing
//      of src/bot; the framework (src/bot/framework/, with the docs registry and renderers);
//      the features (src/bot/features/<name>/); the bot itself (the files directly in
//      src/bot, src/bot/interactions/ and the feature list, src/bot/features/list.ts); and
//      the website generator (src/bot/site/), which takes the whole bot. Above the
//      features, a feature is imported only through its index.ts.
//   5. The demo (npm run demo) and the fake Discord's own entry points (sim/bin/, which the
//      NixOS tests run) run under plain Node, which needs a file's extension: every module
//      they load names the files it loads with theirs. Vitest and tsc resolve a path
//      without one, so only this catches a missing one.
// Prints each problem and exits 1 if there is any. Reads the code with the TypeScript
// compiler the project already has.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "src");

/**
 * The modules of a feature other features may import (besides its index.ts), and why.
 * @type {Record<string, string>}
 */
const PUBLIC = {
	// a saved reply can send a saved panel
	"panels/send.ts": "custom commands send panels",
	// the debug feature's owner tools and samples
	"panels/buttons.ts": "debug's samples",
	"autodelete/storage.ts": "debug's setautodeletelimit and /diagnose",
	"tickets/storage.ts": "debug's /diagnose",
	// a ticket shows quickrank's rank menu for its creator
	"quickrank/ticket-menu.ts": "tickets",
	// /send posts through the Send form and its checks
	"msgtools/write.ts": "channels' /send",
	// the message menu has Delete from here down, after Edit and View source
	"channels/purge.ts": "msgtools' message menu",
};

/**
 * Features that may import any other feature's modules, and why.
 * @type {Record<string, string>}
 */
const SEES_INTERNALS = {
	styles: "the owner's sample gallery shows the games' real boards and buttons",
};

/** @param {string} dir @returns {string[]} */
function walk(dir) {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
		const p = path.join(dir, e.name);
		if (e.isDirectory()) return walk(p);
		return p.endsWith(".ts") ? [p] : [];
	});
}

/** @param {string} from @param {string} spec @returns {string | undefined} */
function resolve(from, spec) {
	if (!spec.startsWith(".")) return undefined;
	const base = path.resolve(path.dirname(from), spec);
	for (const f of [base, base + ".ts", path.join(base, "index.ts")])
		if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
	return undefined;
}

/**
 * Each module's imports: `runtime` loads the module, `all` includes type-only ones.
 * @param {string} file
 */
function importsOf(file) {
	const sf = ts.createSourceFile(
		file,
		fs.readFileSync(file, "utf-8"),
		ts.ScriptTarget.Latest,
		false,
	);
	/** @type {string[]} */
	const runtime = [];
	/** @type {string[]} */
	const all = [];
	/** the specifiers of the runtime imports, as written */
	/** @type {{ spec: string; target: string }[]} */
	const loads = [];
	for (const st of sf.statements) {
		let spec;
		let typeOnly = false;
		if (
			ts.isImportDeclaration(st) &&
			ts.isStringLiteral(st.moduleSpecifier)
		) {
			spec = st.moduleSpecifier.text;
			const c = st.importClause;
			const named = c?.namedBindings;
			typeOnly =
				!!c &&
				(c.isTypeOnly ||
					(!c.name &&
						!!named &&
						ts.isNamedImports(named) &&
						named.elements.length > 0 &&
						named.elements.every((e) => e.isTypeOnly)));
		} else if (
			ts.isExportDeclaration(st) &&
			st.moduleSpecifier &&
			ts.isStringLiteral(st.moduleSpecifier)
		) {
			spec = st.moduleSpecifier.text;
			typeOnly = st.isTypeOnly;
		}
		const target = spec === undefined ? undefined : resolve(file, spec);
		if (!target) continue;
		all.push(target);
		if (!typeOnly) {
			runtime.push(target);
			loads.push({ spec: /** @type {string} */ (spec), target });
		}
	}
	return { runtime, all, loads };
}

const files = walk(src);
const imports = new Map(files.map((f) => [f, importsOf(f)]));
const rel = (/** @type {string} */ f) =>
	path.relative(src, f).split(path.sep).join("/");
/** @type {string[]} */
const problems = [];

// 1. cycles: the strongly connected components of the runtime imports (Tarjan)
{
	let next = 0;
	/** @type {string[]} */
	const stack = [];
	const onStack = new Set();
	/** @type {Map<string, number>} */
	const index = new Map();
	/** @type {Map<string, number>} */
	const low = new Map();
	/** @param {string} v */
	const visit = (v) => {
		index.set(v, next);
		low.set(v, next);
		next++;
		stack.push(v);
		onStack.add(v);
		for (const w of imports.get(v)?.runtime ?? []) {
			if (!index.has(w)) {
				visit(w);
				low.set(v, Math.min(low.get(v) ?? 0, low.get(w) ?? 0));
			} else if (onStack.has(w))
				low.set(v, Math.min(low.get(v) ?? 0, index.get(w) ?? 0));
		}
		if (low.get(v) !== index.get(v)) return;
		/** @type {string[]} */
		const component = [];
		let w;
		do {
			w = /** @type {string} */ (stack.pop());
			onStack.delete(w);
			component.push(w);
		} while (w !== v);
		if (component.length > 1)
			problems.push(
				"import cycle: " + component.map(rel).sort().join(", "),
			);
	};
	for (const f of files) if (!index.has(f)) visit(f);
}

// 2. and 3. layers
const LIB_MAY_IMPORT = ["lib/", "env.ts", "observability/log.ts"];
for (const [file, { all }] of imports) {
	const from = rel(file);
	const fromFeature = /^bot\/features\/([^/]+)\//.exec(from)?.[1];
	for (const target of all) {
		const to = rel(target);
		if (
			from.startsWith("lib/") &&
			!LIB_MAY_IMPORT.some(
				(p) => to === p || (p.endsWith("/") && to.startsWith(p)),
			)
		)
			problems.push(
				`${from} imports ${to}: src/lib/ knows nothing of the bot`,
			);
		const m = /^bot\/features\/([^/]+)\/(.+)$/.exec(to);
		if (
			fromFeature &&
			m &&
			m[1] !== fromFeature &&
			m[2] !== "index.ts" &&
			!Object.hasOwn(SEES_INTERNALS, fromFeature) &&
			!Object.hasOwn(PUBLIC, `${m[1]}/${m[2]}`)
		)
			problems.push(
				`${from} imports ${to}: another feature's internals (use its index.ts, or add the module to PUBLIC in scripts/check-imports.mjs)`,
			);
	}
}

// 4. the layers of src/bot
/** @param {string} f a path relative to src/ @returns {number} */
function layerOf(f) {
	if (!f.startsWith("bot/")) return 0;
	if (f.startsWith("bot/framework/")) return 1;
	if (f.startsWith("bot/site/")) return 4;
	if (/^bot\/features\/[^/]+\//.test(f)) return 2;
	return 3;
}
const LAYERS = [
	"the rest of src/",
	"the framework",
	"a feature",
	"the bot",
	"the website generator",
];
for (const [file, { all }] of imports) {
	const from = rel(file);
	const layer = layerOf(from);
	for (const target of all) {
		const to = rel(target);
		const toLayer = layerOf(to);
		if (toLayer > layer)
			problems.push(
				`${from} imports ${to}: ${LAYERS[layer]} doesn't import ${LAYERS[toLayer]}, the layer above it`,
			);
		else if (
			layer > 2 &&
			toLayer === 2 &&
			!/^bot\/features\/[^/]+\/index\.ts$/.test(to)
		)
			problems.push(
				`${from} imports ${to}: outside the features, a feature is used through its index.ts`,
			);
	}
}

// 5. what plain Node loads
{
	const entries = [
		path.join(root, "demo", "main.ts"),
		...walk(path.join(root, "sim", "bin")),
	];
	const seen = new Set(entries);
	const queue = [...entries];
	while (queue.length) {
		const file = /** @type {string} */ (queue.shift());
		for (const { spec, target } of importsOf(file).loads) {
			if (!/\.[cm]?[jt]s$|\.json$/.test(spec))
				problems.push(
					`${path.relative(root, file)} imports "${spec}" without its extension: plain Node loads it (npm run demo, sim/bin/)`,
				);
			if (!seen.has(target)) {
				seen.add(target);
				queue.push(target);
			}
		}
	}
}

for (const p of problems) console.error(p);
if (problems.length) {
	console.error(`\n${problems.length} import problem(s)`);
	process.exit(1);
}
