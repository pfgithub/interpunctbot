// Preloaded (node -r) into the bot by genDocs("pages") (run.ts). When the bot calls the site
// generator with its docs: in place of generating the site, it writes what each docs page is
// and what's out of step (src/bot/site/drift.ts) and exits.
"use strict";
const path = require("node:path");
const { built, onSitegen, writeDump } = require("./preload-lib.cjs");

function dump(docs, slashCommands) {
	const pages = [...docs.pages()].map((p) => ({
		path: p.path,
		hidden: p.hidden === true,
		error: p.error === true,
		command: docs.commandAt(p.path)?.name,
		more: p.more !== undefined,
		panel: p.panel,
	}));
	const { helpDrift } = require(path.join(built, "bot", "site", "drift.js"));
	writeDump({ pages, drift: helpDrift(docs, slashCommands) });
	process.exit(0);
}

onSitegen((exports) => ({
	...exports,
	generateSite: async (_out, docs, slashCommands) =>
		dump(docs, slashCommands),
}));
