// scripts/strings/evaluate.mts: a recorded tree's entries made again with their code now,
// called with what they were given.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { Evaluator } from "../../../scripts/strings/evaluate.mts";
import {
	bindCalls,
	render,
	str,
	type TextNode,
} from "../../../src/bot/framework/text-tree.ts";

const root = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../../..",
);
const FILE = "src/bot/features/x/strings.en.ts";
const code = (body: string) =>
	`import { defineCatalog, md, plain } from "../../framework/i18n";\nimport type { Text } from "../../framework/markup";\n${body}`;

const ev = new Evaluator(root);
const catalogOf = (body: string) => {
	const c = ev.catalog("x", FILE, code(body));
	return (area: string) => {
		if (area !== "x") throw new Error("no such area");
		return c;
	};
};
const entry = (
	key: string,
	node: TextNode,
	args?: TextNode extends never ? never : unknown[],
): TextNode =>
	({ k: "entry", key, node, ...(args ? { args } : {}) }) as TextNode;

test("an entry is made again with its code now and what it was given, its values' entries too", () => {
	const catalogs = catalogOf(`
const unit = (n: number) => plain\`\${n} min\`;
export const en = defineCatalog({
	isNow: (channel: Text, d: Text) => md\`\${d} of slowmode in \${channel}\`,
	duration: (n: number) => unit(n),
});`);
	const was = entry("x.isNow", str("Slowmode in #general is 5 minutes"), [
		{ text: str("#general") },
		{ text: entry("x.duration", str("5 minutes"), [5]) },
	]);
	const { tree, problems } = ev.rebuild(was, catalogs);
	expect(problems).toEqual([]);
	expect(render(tree)).toBe("5 min of slowmode in #general");
});

test("what can't be made again stays as recorded, saying why", () => {
	const catalogs = catalogOf(`
export const en = defineCatalog({
	a: (x: unknown) => md\`A \${String(x)}\`,
	b: () => { throw new Error("no"); },
});`);
	const out = ev.rebuild(
		{
			k: "seq",
			nodes: [
				entry("x.a", str("old a"), [{ opaque: "a Guild" }]),
				entry("x.b", str("old b"), []),
				entry("x.gone", str("old gone")),
			],
		},
		catalogs,
	);
	expect(render(out.tree)).toBe("old aold bold gone");
	expect(out.problems).toEqual([
		"x.a: it was given a Guild, which can't be made again",
		"x.b: no",
		"x.gone: it gives no text now",
	]);
});

test("a text with helper calls is bound as it was", () => {
	const catalogs = catalogOf(`
export const en = defineCatalog({ a: md\`Run {Command|purge} or {Interpunct}.\` });`);
	const was = entry(
		"x.a",
		bindCalls(
			{ k: "piece", strings: ["Use {Command|purge}."], values: [] },
			(fn, args) => str(`<${fn}:${args.join(",")}>`),
		),
	);
	expect(render(ev.rebuild(was, catalogs).tree)).toBe(
		"Run <Command:purge> or {Interpunct}.",
	);
});

test("an entry in a list is its item, a function's or an object's", () => {
	const catalogs = catalogOf(`
export const en = defineCatalog({
	steps: [(n: number) => md\`one \${n}\`, (n: number) => md\`two \${n}\`],
	samples: [{ what: md\`first\` }, { what: md\`second\` }],
});`);
	const item = (key: string, n: number, args?: unknown[]): TextNode =>
		({
			k: "entry",
			key,
			node: str("old"),
			items: [n],
			...(args ? { args } : {}),
		}) as TextNode;
	expect(render(ev.rebuild(item("x.steps", 1, [3]), catalogs).tree)).toBe(
		"two 3",
	);
	expect(render(ev.rebuild(item("x.samples.what", 1), catalogs).tree)).toBe(
		"second",
	);
});
