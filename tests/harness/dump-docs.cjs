// Preloaded (node -r) into a bot started with --gen-docs by tests/harness/docs-dump.ts. When
// the bot asks for the site generator, every feature is built and its docs registered: in
// place of generating the site, it writes what each docs page is and what's out of step
// (src/docs/drift.ts) to DOCS_OUT as JSON and exits. The built modules are CommonJS, so
// `require` returns the bot's own instances.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const built = path.join(__dirname, "..", "..", "built");
const sitegen = path.join(built, "src", "docs", "sitegen.js");

function dump() {
	const docs = require(path.join(built, "src", "docs", "registry.js"));
	const pages = Object.values(docs.globalDocs).map((p) => ({
		path: p.path,
		hidden: p.hidden === true,
		error: p.error === true,
		command: docs.globalCommandHelp[p.path]?.name,
		more: p.more !== undefined,
		panel: p.panel,
	}));
	const { helpDrift } = require(path.join(built, "src", "docs", "drift.js"));
	fs.writeFileSync(
		process.env.DOCS_OUT,
		JSON.stringify({ pages, drift: helpDrift() }),
	);
	process.exit(0);
}

const load = Module._load;
Module._load = function (request, parent, isMain) {
	const exports = load.apply(this, arguments);
	if (Module._resolveFilename(request, parent, isMain) === sitegen)
		return { ...exports, generateSite: async () => dump() };
	return exports;
};
