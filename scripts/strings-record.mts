// npm run strings:record: builds the bot with each string marked (scripts/strings/marked-build.mts)
// and runs the scenario tests against it with STRINGS_RECORD_DIR set, so the fake Discord
// records every message, form and command list the bot sends, with the marks that say which
// string each part is (sim/fake-discord/record.ts). The strings as they are now are saved
// beside it. Then built/ is built again without the marks. The string review
// (npm run strings:review) shows each string in what was recorded. A failing test still
// leaves what it recorded, and a few always fail against the marked build
// (plans/string-review.md). Extra arguments go to vitest (a test file, to record one).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	RECORD_DIR,
	RECORDED_CATALOG,
	readRecorded,
} from "./strings/contexts.mts";
import { readCatalog } from "./strings/catalog.mts";
import { buildMarked } from "./strings/marked-build.mts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, RECORD_DIR);

fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const catalog = readCatalog({ root });
fs.writeFileSync(path.join(root, RECORDED_CATALOG), JSON.stringify(catalog));

console.log("strings:record: building the bot with its strings marked…");
const unmarked = buildMarked(root, catalog);
let testsFailed: boolean;
try {
	const result = spawnSync(
		process.execPath,
		[
			path.join(root, "node_modules", "vitest", "vitest.mjs"),
			"run",
			"--project",
			"scenarios",
			...process.argv.slice(2),
		],
		{
			stdio: "inherit",
			env: { ...process.env, STRINGS_RECORD_DIR: dir, SKIP_BUILD: "1" },
		},
	);
	if (result.error) throw result.error;
	testsFailed = result.status !== 0;
} finally {
	console.log("strings:record: building the bot again without the marks…");
	const rebuilt = spawnSync(
		process.execPath,
		[
			path.join(root, "node_modules", "typescript", "bin", "tsc"),
			"-p",
			path.join(root, "tsconfig.test-build.json"),
		],
		{ stdio: "inherit", cwd: root },
	);
	if (rebuilt.status !== 0)
		console.error("strings:record: the rebuild failed");
}

const rec = readRecorded(root);
const seen = rec?.byString.size ?? 0;
console.log(
	[
		"",
		`strings:record: ${rec?.contexts.length ?? 0} different things the bot sent, in ${RECORD_DIR}.`,
		`${seen} of ${catalog.length} strings are in them.`,
		...(unmarked.length
			? [
					`${unmarked.length} places couldn't be marked: ${unmarked
						.slice(0, 10)
						.map((l) => `${l.file}:${l.line}`)
						.join(", ")}${unmarked.length > 10 ? ", …" : ""}`,
				]
			: []),
		...(testsFailed
			? [
					"Some tests failed against the marked build: a few always do (plans/string-review.md).",
				]
			: []),
		...(rec?.broken
			? [
					`${rec.broken} sent strings were cut short by the code (no end mark).`,
				]
			: []),
	].join("\n"),
);
// what was recorded is what this is for: no recording is the failure
process.exit(rec && rec.contexts.length > 0 ? 0 : 1);
