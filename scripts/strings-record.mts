// npm run strings:record: runs the scenario tests with STRINGS_RECORD_DIR set, so the fake
// Discord records every message, form and command list the bot sends, and the bot the
// trees of their texts, which say which string each part of a text is
// (sim/fake-discord/record.ts, src/transport/text-trees.ts). The strings as they are now
// are saved beside it. The string review (npm run strings:review) shows each string in
// what was recorded. A failing test still leaves what it recorded. Extra arguments go to
// vitest (a test file, to record one).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	RECORD_DIR,
	RECORDED_CATALOG,
	readRecorded,
	untraced,
} from "./strings/contexts.mts";
import { readCatalog } from "./strings/catalog.mts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, RECORD_DIR);

fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const catalog = readCatalog({ root });
fs.writeFileSync(path.join(root, RECORDED_CATALOG), JSON.stringify(catalog));

const result = spawnSync(
	process.execPath,
	[
		path.join(root, "node_modules", "vitest", "vitest.mjs"),
		"run",
		"--project",
		"scenarios",
		...process.argv.slice(2),
	],
	{ stdio: "inherit", env: { ...process.env, STRINGS_RECORD_DIR: dir } },
);
if (result.error) throw result.error;

const rec = readRecorded(root);
const seen = rec?.byString.size ?? 0;
// texts no catalog string is in: what the bot shows without a tree (user text, or a gap)
const bare = new Set(rec?.contexts.flatMap(untraced) ?? []);
console.log(
	[
		"",
		`strings:record: ${rec?.contexts.length ?? 0} different things the bot sent, in ${RECORD_DIR}.`,
		`${seen} of ${catalog.length} strings are in them.`,
		`${bare.size} different texts in them have no string (users' text, or text the bot built some other way)${
			bare.size
				? `, such as: ${[...bare]
						.slice(0, 5)
						.map((t) => JSON.stringify(t.slice(0, 60)))
						.join(", ")}`
				: ""
		}.`,
		...(result.status !== 0 ? ["Some tests failed."] : []),
	].join("\n"),
);
// what was recorded is what this is for: no recording is the failure
process.exit(rec && rec.contexts.length > 0 ? 0 : 1);
