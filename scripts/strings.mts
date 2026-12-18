// npm run strings: the strings of the bot's catalogs and which of them the owner has approved
// (plans/string-review.md).
//
//   npm run strings              how many are approved, and the ones waiting
//   npm run strings -- check     the same, and exit 1 if any is waiting (the deploy runs this)
//   npm run strings -- list      every string, as JSON
//
// With GITHUB_STEP_SUMMARY set, the waiting strings also go to the job's summary.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readCatalog } from "./strings/catalog.mts";
import { FLAGS, readFlags } from "./strings/flags.mts";
import { LEDGER, readLedger, status, type Pending } from "./strings/ledger.mts";
import { dedent } from "./strings/rewrite.mts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const command = process.argv[2] ?? "status";
if (!["status", "check", "list"].includes(command)) {
	console.error(
		`npm run strings -- [status | check | list] (not ${command})`,
	);
	process.exit(2);
}

const catalog = readCatalog({ root });
if (command === "list") {
	// written at once: process.exit would cut off a piped console.log
	fs.writeSync(1, JSON.stringify(catalog, null, "\t") + "\n");
	process.exit(0);
}

/** Code, each line indented. */
const indent = (code: string) => code.replace(/^/gm, "    ");
/** An entry's code without the indentation of its place. */
const codeOf = (e: Pending) =>
	dedent(fs.readFileSync(path.join(root, e.location.file), "utf8"), e).code;

const { approved, pending } = status(catalog, readLedger(root));
const where = (p: Pending) => `${p.location.file}:${p.location.line}`;

console.log(
	`${approved.length} of ${catalog.length} strings approved, ${pending.length} waiting for review (${LEDGER}).`,
);
for (const p of pending) {
	console.log(`\n${p.key}  ${where(p)}\n${indent(codeOf(p))}`);
	if (p.was !== undefined) console.log(`  was:\n${indent(p.was)}`);
}
const flags = readFlags(root);
if (flags.length > 0)
	console.log(
		`\n${flags.length} examples flagged in the review to come back to (${FLAGS}):\n` +
			flags
				.map(
					(f) =>
						`  ${f.key}, in ${f.test || "the commands at start"}: ${f.note}`,
				)
				.join("\n"),
	);
if (pending.length > 0)
	console.log(
		"\nTo review them: npm run strings:record, then npm run strings:review (each string where it shows, to edit and approve).",
	);

const summary = process.env.GITHUB_STEP_SUMMARY;
if (summary) {
	const cell = (s: string) =>
		JSON.stringify(s).slice(1, -1).replace(/\|/g, "\\|").slice(0, 300);
	const lines = [
		`### Strings: ${pending.length} waiting for review`,
		"",
		`${approved.length} of ${catalog.length} approved.` +
			(pending.length ? " A deploy needs every one approved." : ""),
		"",
	];
	if (pending.length > 0) {
		lines.push("| key | code | was |", "| --- | --- | --- |");
		for (const p of pending.slice(0, 200))
			lines.push(
				`| ${p.key} (${where(p)}) | ${cell(codeOf(p))} | ${p.was === undefined ? "" : cell(p.was)} |`,
			);
		if (pending.length > 200)
			lines.push("", `… and ${pending.length - 200} more.`);
	}
	fs.appendFileSync(summary, lines.join("\n") + "\n");
}

if (command === "check" && pending.length > 0) {
	console.error(
		`\n${pending.length} strings aren't approved: not deploying.`,
	);
	process.exit(1);
}
