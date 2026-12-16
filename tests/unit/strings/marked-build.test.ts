// scripts/strings/marked-build.mts: the bot built with each string marked, on a small project.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { readCatalog } from "../../../scripts/strings/catalog.mts";
import { buildMarked } from "../../../scripts/strings/marked-build.mts";
import { readMarks } from "../../../sim/string-marks.ts";

let root: string;
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "interpunct-marked-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

test("a catalog's strings, templates and tagged templates are marked; the rest of the code isn't", () => {
	fs.writeFileSync(
		path.join(root, "tsconfig.test-build.json"),
		JSON.stringify({
			compilerOptions: {
				outDir: "./built",
				rootDir: ".",
				module: "commonjs",
				target: "es2022",
			},
			include: ["src/**/*"],
		}),
	);
	fs.mkdirSync(path.join(root, "src/bot/features/x"), { recursive: true });
	fs.writeFileSync(
		path.join(root, "src/bot/catalogs.ts"),
		`import { stringsEn as x } from "./features/x";\nexport const en = { x };\n`,
	);
	fs.writeFileSync(
		path.join(root, "src/bot/features/x/strings.en.ts"),
		`
const md = (s: TemplateStringsArray, ...v: unknown[]) =>
	s.reduce((a, t, i) => a + t + (i < v.length ? String(v[i]) : ""), "");
const defineCatalog = <T,>(t: T) => t;
export const en = defineCatalog({
	notText: "That channel isn't a text channel.",
	only: (who: string) => \`Only \${who} can do that.\`,
	cancel: (c: string) => md\`Use \${c} to stop.\`,
	cancelLabel: "Cancel",
});
`,
	);
	fs.writeFileSync(
		path.join(root, "src/bot/features/x/use.ts"),
		`import { en } from "./strings.en";
export const id = { custom_id: "x:cancel" };
export const out = [en.notText, en.only("bob"), en.cancel(en.cancelLabel)];
`,
	);
	const catalog = readCatalog({ root });
	expect(buildMarked(root, catalog)).toEqual([]);
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- the build is CommonJS
	const built = require(
		path.join(root, "built/src/bot/features/x/use.js"),
	) as {
		out: string[];
		id: { custom_id: string };
	};
	const ids = new Map(
		catalog.flatMap((e) => e.locations).map((l, i) => [i, l.line]),
	);
	const read = built.out.map((s) => {
		const r = readMarks(s);
		return {
			text: r.text,
			lines: r.spans.map((sp) => ids.get(sp.place)),
		};
	});
	expect(read).toEqual([
		{ text: "That channel isn't a text channel.", lines: [6] },
		{ text: "Only bob can do that.", lines: [7] },
		{ text: "Use Cancel to stop.", lines: [8, 9] },
	]);
	expect(built.id.custom_id).toBe("x:cancel");
});
