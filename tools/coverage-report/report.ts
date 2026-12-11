// The second half of `npm run coverage`: merges the two kinds of coverage the test run
// collected and writes the report.
//
// - coverage/vitest/coverage-final.json: the code the tests import directly (vitest's v8
//   provider; a few files: tests/unit, tests/edge)
// - coverage/bot/*.json: V8 coverage of built/ from every bot and edge process
//   (tests/harness/start-bot.ts), mapped back to the TypeScript through the inline source maps
//   with the converter and parser vitest's provider uses
//
// Files neither loaded count as entirely uncovered. The two halves see different
// JavaScript for the same file (vite's transform and tsc's output), so where both cover a
// file its statements, branches and functions appear twice; its lines are merged
// correctly (a line is covered if either half ran it), which is why the table uses lines.
//
// Writes coverage/index.html, coverage/coverage-final.json (istanbul) and
// coverage/summary.md (lines covered per file under src/, worst first).
import fs from "node:fs";
import path from "node:path";
import type { Profiler } from "node:inspector";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mergeProcessCovs, type ProcessCov } from "@bcoe/v8-coverage";
import astV8ToIstanbul from "ast-v8-to-istanbul";
import libCoverage from "istanbul-lib-coverage";
import libReport from "istanbul-lib-report";
import reports from "istanbul-reports";
import { parseAstAsync } from "vitest/node";

const ROOT = path.resolve(import.meta.dirname, "../..");
const OUT = path.join(ROOT, "coverage");

const map = libCoverage.createCoverageMap({});

const vitestJson = path.join(OUT, "vitest", "coverage-final.json");
if (fs.existsSync(vitestJson))
	map.merge(
		JSON.parse(
			fs.readFileSync(vitestJson, "utf8"),
		) as libCoverage.CoverageMapData,
	);

const botDir = path.join(OUT, "bot");
const processCovs = fs.existsSync(botDir)
	? fs
			.readdirSync(botDir)
			.map(
				(f) =>
					JSON.parse(
						fs.readFileSync(path.join(botDir, f), "utf8"),
					) as ProcessCov,
			)
	: [];
/** Istanbul coverage of a file in built/ (`functions` from V8), keyed by its TypeScript source. */
async function convertBuilt(
	file: string,
	functions: Profiler.FunctionCoverage[],
): Promise<libCoverage.CoverageMapData> {
	const code = fs.readFileSync(file, "utf8");
	// tsc's inlineSourceMap
	const inline =
		/\/\/# sourceMappingURL=data:application\/json;base64,(\S+)\s*$/.exec(
			code,
		);
	if (!inline) return {};
	return astV8ToIstanbul({
		code,
		sourceMap: JSON.parse(
			Buffer.from(inline[1]!, "base64").toString(),
		) as Parameters<typeof astV8ToIstanbul>[0]["sourceMap"],
		// eslint-disable-next-line @typescript-eslint/no-deprecated -- vitest/node exports no replacement
		ast: parseAstAsync(code),
		coverage: { url: pathToFileURL(file).href, functions },
	});
}

for (const script of mergeProcessCovs(processCovs).result) {
	const file = fileURLToPath(script.url);
	if (fs.existsSync(file))
		map.merge(await convertBuilt(file, script.functions));
}

// what neither half loaded: everything tsc built, with no coverage
const seen = new Set(map.files());
for (const entry of fs.readdirSync(path.join(ROOT, "built"), {
	recursive: true,
	encoding: "utf8",
})) {
	if (!entry.endsWith(".js")) continue;
	const source = path.join(ROOT, entry.replace(/\.js$/, ".ts"));
	if (!seen.has(source) && fs.existsSync(source))
		map.merge(await convertBuilt(path.join(ROOT, "built", entry), []));
}

const rel = (file: string) =>
	path.relative(ROOT, file).split(path.sep).join("/");
// the repository's own TypeScript, not the tests or the build output
map.filter((file) => /^(src\/|[^/]+\.ts$)/.test(rel(file)));

fs.writeFileSync(
	path.join(OUT, "coverage-final.json"),
	JSON.stringify(map.toJSON()),
);
const context = libReport.createContext({
	dir: OUT,
	coverageMap: map,
	defaultSummarizer: "nested",
});
reports.create("html").execute(context);
reports.create("text-summary").execute(context);

const rows = map
	.files()
	.map((file) => ({
		file: rel(file),
		lines: map.fileCoverageFor(file).toSummary().lines,
	}))
	.filter((r) => r.file.startsWith("src/"))
	.map((r) => ({
		...r,
		pct: r.lines.total ? (100 * r.lines.covered) / r.lines.total : 100,
	}))
	// worst first; among equals, the most uncovered lines first
	.sort(
		(a, b) =>
			a.pct - b.pct ||
			b.lines.total - b.lines.covered - (a.lines.total - a.lines.covered),
	);
const table = [
	"| file | lines % | covered / total |",
	"| --- | ---: | ---: |",
	...rows.map(
		(r) =>
			`| \`${r.file}\` | ${r.pct.toFixed(1)} | ${r.lines.covered} / ${r.lines.total} |`,
	),
].join("\n");
fs.writeFileSync(path.join(OUT, "summary.md"), table + "\n");
console.log(
	`\n${rows.length} files under src/; per-file table in coverage/summary.md, report in coverage/index.html`,
);
