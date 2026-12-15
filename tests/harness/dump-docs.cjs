// Preloaded (node -r) into a bot started with --gen-docs by tests/harness/docs-dump.ts. Once
// every module has loaded and the docs registry has closed registration (its first timer
// tick), writes what each docs page is and what's out of step (src/docs/drift.ts) to DOCS_OUT
// as JSON and exits before the docs are generated. The built modules are CommonJS, so `require` returns the bot's own instances.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const built = path.join(__dirname, "..", "..", "built");
setTimeout(() => {
	setTimeout(() => {
		const docs = require(path.join(built, "src", "docs", "registry.js"));
		const pages = Object.values(docs.globalDocs).map((p) => ({
			path: p.path,
			hidden: p.hidden === true,
			error: p.error === true,
			command: docs.globalCommandHelp[p.path]?.name,
			more: p.more !== undefined,
			panel: p.panel,
		}));
		const { helpDrift } = require(
			path.join(built, "src", "docs", "drift.js"),
		);
		fs.writeFileSync(
			process.env.DOCS_OUT,
			JSON.stringify({ pages, drift: helpDrift() }),
		);
		process.exit(0);
	}, 0);
}, 0);
