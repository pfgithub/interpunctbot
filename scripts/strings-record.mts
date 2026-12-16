// npm run strings:record: runs the scenario tests with STRINGS_RECORD_DIR set, so the fake
// Discord records every message, form and command list the bot sends
// (sim/fake-discord/record.ts), and saves the strings as they are now beside it. The string
// review (npm run strings:review) shows each string in what was recorded. A failing test
// still leaves what it recorded. Extra arguments go to vitest (a test file, to record one).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RECORD_DIR, RECORDED_CATALOG } from "./strings/contexts.mts";
import { extract } from "./strings/extract.mts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, RECORD_DIR);

fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
// the strings the bot is built with: what the recordings will show
fs.writeFileSync(
	path.join(root, RECORDED_CATALOG),
	JSON.stringify(extract({ root })),
);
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
const lines = fs
	.readdirSync(dir)
	.filter((f) => f.endsWith(".jsonl"))
	.reduce(
		(n, f) =>
			n +
			fs.readFileSync(path.join(dir, f), "utf8").split("\n").length -
			1,
		0,
	);
console.log(`\nstrings:record: ${lines} things the bot sent, in ${RECORD_DIR}`);
process.exit(result.status ?? 1);
