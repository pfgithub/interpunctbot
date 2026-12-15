// `npm run lint:cycles`: fails if modules under src/ import each other in a cycle. A cycle
// means one of them is used before it has loaded (undefined at import time), and it hides
// which part depends on which. Type-only imports don't count: they vanish from the output.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../..",
);
const SRC = path.join(ROOT, "src");

function sourceFiles(dir: string): string[] {
	return fs
		.readdirSync(dir, { withFileTypes: true, recursive: true })
		.filter(
			(e) =>
				e.isFile() && /\.ts$/.test(e.name) && !/\.d\.ts$/.test(e.name),
		)
		.map((e) => path.join(e.parentPath, e.name));
}

/** The modules a file imports at run time (value imports and re-exports, dynamic ones too). */
function valueImports(file: string): string[] {
	const text = fs.readFileSync(file, "utf-8");
	const source = ts.createSourceFile(
		file,
		text,
		ts.ScriptTarget.Latest,
		true,
	);
	const specifiers: string[] = [];
	const visit = (node: ts.Node) => {
		if (ts.isImportDeclaration(node)) {
			const clause = node.importClause;
			const typeOnly =
				clause !== undefined &&
				(clause.phaseModifier === ts.SyntaxKind.TypeKeyword ||
					(clause.name === undefined &&
						clause.namedBindings !== undefined &&
						ts.isNamedImports(clause.namedBindings) &&
						clause.namedBindings.elements.length > 0 &&
						clause.namedBindings.elements.every(
							(e) => e.isTypeOnly,
						)));
			if (!typeOnly && ts.isStringLiteral(node.moduleSpecifier))
				specifiers.push(node.moduleSpecifier.text);
		} else if (
			ts.isExportDeclaration(node) &&
			!node.isTypeOnly &&
			node.moduleSpecifier &&
			ts.isStringLiteral(node.moduleSpecifier)
		)
			specifiers.push(node.moduleSpecifier.text);
		else if (
			ts.isCallExpression(node) &&
			node.expression.kind === ts.SyntaxKind.ImportKeyword &&
			node.arguments[0] &&
			ts.isStringLiteral(node.arguments[0])
		) {
			// a dynamic import runs later, when it's called: not part of a load cycle
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return specifiers
		.filter((s) => s.startsWith("."))
		.map((s) => {
			const base = path.resolve(
				path.dirname(file),
				s.replace(/\.(ts|js)$/, ""),
			);
			for (const candidate of [base + ".ts", path.join(base, "index.ts")])
				if (fs.existsSync(candidate)) return candidate;
			return undefined;
		})
		.filter((f): f is string => f !== undefined);
}

const files = sourceFiles(SRC);
const graph = new Map(files.map((f) => [f, valueImports(f)]));

// Tarjan's strongly connected components: each component of more than one module is a cycle
let index = 0;
const indexOf = new Map<string, number>();
const low = new Map<string, number>();
const stack: string[] = [];
const onStack = new Set<string>();
const cycles: string[][] = [];
function connect(v: string): void {
	indexOf.set(v, index);
	low.set(v, index);
	index++;
	stack.push(v);
	onStack.add(v);
	for (const w of graph.get(v) ?? []) {
		if (!indexOf.has(w)) {
			connect(w);
			low.set(v, Math.min(low.get(v)!, low.get(w)!));
		} else if (onStack.has(w))
			low.set(v, Math.min(low.get(v)!, indexOf.get(w)!));
	}
	if (low.get(v) === indexOf.get(v)) {
		const component: string[] = [];
		let w: string;
		do {
			w = stack.pop()!;
			onStack.delete(w);
			component.push(w);
		} while (w !== v);
		if (component.length > 1) cycles.push(component);
	}
}
for (const f of files) if (!indexOf.has(f)) connect(f);

if (cycles.length) {
	console.error(
		`${cycles.length} import cycle(s) under src/ (value imports):`,
	);
	for (const c of cycles)
		console.error(
			"- " +
				c
					.map((f) => path.relative(ROOT, f))
					.sort()
					.join(", "),
		);
	process.exit(1);
}
console.log(`No import cycles among ${files.length} modules under src/.`);
