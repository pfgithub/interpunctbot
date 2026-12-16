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
import { LEDGER, readLedger, status, type Pending } from "./strings/ledger.mts";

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

const { approved, pending } = status(catalog, readLedger(root));
const where = (p: Pending) =>
	p.locations.map((l) => `${l.file}:${l.line}`).join(", ");

console.log(
	`${approved.length} of ${catalog.length} strings approved, ${pending.length} waiting for review (${LEDGER}).`,
);
for (const p of pending) {
	console.log(`\n${p.id}  ${where(p)}\n    ${JSON.stringify(p.text)}`);
	if (p.was !== undefined) console.log(`    was ${JSON.stringify(p.was)}`);
}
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
		lines.push("| where | text | was |", "| --- | --- | --- |");
		for (const p of pending.slice(0, 200))
			lines.push(
				`| ${where(p)} | ${cell(p.text)} | ${p.was === undefined ? "" : cell(p.was)} |`,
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
