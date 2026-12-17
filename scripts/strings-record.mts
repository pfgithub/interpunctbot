// npm run strings:record: runs the scenario tests with STRINGS_RECORD_DIR set, so the fake
// Discord records every message, form and command list the bot sends, and the bot the
// trees of their texts, with each catalog text under its key (sim/fake-discord/record.ts,
// src/transport/text-trees.ts); then makes the website the same way, each page with its
// texts' trees (src/bot/site/record.ts). The string review (npm run strings:review) shows
// each string in what was recorded. A failing test still leaves what it recorded. Extra
// arguments go to vitest (a test file, to record one); `--dir <dir>` records there instead
// (several recordings at once), and `--missing <key>` lists the entries under a key
// (`tickets`, `framework.args`) that nothing recorded shows.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { RECORD_DIR, readRecorded, untraced } from "./strings/contexts.mts";
import { readCatalog } from "./strings/catalog.mts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { values: opts, positionals } = parseArgs({
	options: {
		/** record here, not to RECORD_DIR (several recordings at once) */
		dir: { type: "string" },
		/** list the entries under this key (`tickets`, `framework.args`) none of it shows */
		missing: { type: "string" },
	},
	allowPositionals: true,
	strict: false,
});
const dir = path.resolve(
	typeof opts.dir === "string" ? opts.dir : path.join(root, RECORD_DIR),
);

/** where the website is made (--gen-docs) */
const site = path.join(dir, "site");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const catalog = readCatalog({ root });

const result = spawnSync(
	process.execPath,
	[
		path.join(root, "node_modules", "vitest", "vitest.mjs"),
		"run",
		"--project",
		"scenarios",
		...positionals,
	],
	{
		stdio: "inherit",
		env: {
			...process.env,
			STRINGS_RECORD_DIR: dir,
			// help as the website shows it (tests/scenarios/help-site.test.ts), for the website below
			HELP_SITE_OUT: path.join(site, "src/generated/discord.json"),
		},
	},
);
if (result.error) throw result.error;
// the website, made as its build makes it, with each page's texts' trees (src/bot/site/record.ts)
const gen = spawnSync(
	process.execPath,
	[path.join(root, "built/src/bot/main.js"), "--gen-docs", site],
	{
		stdio: ["ignore", "ignore", "inherit"],
		env: { ...process.env, NODE_ENV: "test", STRINGS_RECORD_DIR: dir },
	},
);
if (gen.error) throw gen.error;

const rec = readRecorded(root, dir);
// a function or value beside a catalog is in no tree: only the entries count
const entries = catalog.filter((e) => !e.key.includes("@"));
const seen = entries.filter((e) => rec?.byKey.has(e.key)).length;
// texts no catalog entry is in: what the bot shows without a tree, or built without a catalog
const bare = new Set(rec?.contexts.flatMap(untraced) ?? []);
console.log(
	[
		"",
		`strings:record: ${rec?.contexts.length ?? 0} different things the bot sent, in ${path.relative(root, dir)}.`,
		`${seen} of ${entries.length} catalog entries are in them.`,
		`${bare.size} different texts in them have no string (text the bot built without a catalog)${
			bare.size
				? `, such as: ${[...bare]
						.slice(0, 5)
						.map((t) => JSON.stringify(t.slice(0, 60)))
						.join(", ")}`
				: ""
		}.`,
		...(result.status !== 0 ? ["Some tests failed."] : []),
		...(gen.status !== 0 ? ["Making the website failed."] : []),
	].join("\n"),
);
if (typeof opts.missing === "string") {
	const under = opts.missing;
	const missing = entries.filter(
		(e) =>
			(e.key === under || e.key.startsWith(under + ".")) &&
			!rec?.byKey.has(e.key),
	);
	console.log(
		`${missing.length} entries under ${under} not in what was recorded:` +
			missing
				.map(
					(e) =>
						`\n  ${e.key}  (${e.location.file}:${e.location.line})`,
				)
				.join(""),
	);
}
// what was recorded is what this is for: no recording is the failure
process.exit(rec && rec.contexts.length > 0 ? 0 : 1);
