// scripts/strings/marked-build.mts: the bot built with each string marked, on a small project.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { extract } from "../../../scripts/strings/extract.mts";
import { buildMarked } from "../../../scripts/strings/marked-build.mts";
import { readMarks } from "../../../sim/string-marks.ts";

let root: string;
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "interpunct-marked-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

test("strings, templates and tagged templates are marked; the rest of the code isn't", () => {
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
		path.join(root, "src/bot/features/x/a.ts"),
		`
const markup = (s: TemplateStringsArray, ...v: unknown[]) =>
	s.reduce((a, t, i) => a + t + (i < v.length ? String(v[i]) : ""), "");
const fail = (t: string) => t;
const who = "bob";
export const out = [
	fail("That channel isn't a text channel."),
	fail(\`Only \${who} can do that.\`),
	markup\`Use \${fail("Cancel")} to stop.\`,
];
export const id = { custom_id: "x:cancel" };
`,
	);
	const catalog = extract({ root });
	expect(buildMarked(root, catalog)).toEqual([]);
	// eslint-disable-next-line @typescript-eslint/no-require-imports -- the build is CommonJS
	const built = require(path.join(root, "built/src/bot/features/x/a.js")) as {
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
		{ text: "That channel isn't a text channel.", lines: [7] },
		{ text: "Only bob can do that.", lines: [8] },
		{ text: "Use Cancel to stop.", lines: [9, 9] },
	]);
	expect(built.id.custom_id).toBe("x:cancel");
});
