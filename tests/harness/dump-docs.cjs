// Preloaded (node -r) into a bot started with --gen-docs by tests/harness/docs-dump.ts. When
// the bot calls the site generator with its docs: in place of generating the site, it
// writes what each docs page is and what's out of step (src/bot/site/drift.ts) to DOCS_OUT as
// JSON and exits. The built modules are CommonJS, so
// `require` returns the bot's own instances.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
/** Node's module loader, with the internals these hooks replace (not in its types). */
const Module =
	/** @type {{ _load: Function, _resolveFilename: (...args: unknown[]) => string }} */ (
		/** @type {unknown} */ (require("node:module"))
	);

const built = path.join(__dirname, "..", "..", "built");

/** @param {string} name the variable with the output file's path */
function outFile(name) {
	const file = process.env[name];
	if (!file) throw new Error(name + " is not set");
	return file;
}
const sitegen = path.join(built, "src", "bot", "site", "sitegen.js");

function dump(docs, slashCommands) {
	const pages = [...docs.pages()].map((p) => ({
		path: p.path,
		hidden: p.hidden === true,
		error: p.error === true,
		command: docs.commandAt(p.path)?.name,
		more: p.more !== undefined,
		panel: p.panel,
	}));
	const { helpDrift } = require(
		path.join(built, "src", "bot", "site", "drift.js"),
	);
	fs.writeFileSync(
		outFile("DOCS_OUT"),
		JSON.stringify({ pages, drift: helpDrift(docs, slashCommands) }),
	);
	process.exit(0);
}

const load = Module._load;
Module._load = function (request, parent, isMain) {
	const exports = load.apply(this, arguments);
	if (Module._resolveFilename(request, parent, isMain) === sitegen)
		return {
			...exports,
			generateSite: async (_out, docs, slashCommands) =>
				dump(docs, slashCommands),
		};
	return exports;
};
