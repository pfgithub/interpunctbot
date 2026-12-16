// What the gen-docs preloads share: where the build is, a hook on what `require` returns for
// the built site generator, and writing what the preload found for the test
// (tests/harness/gen-docs/run.ts). The built modules are CommonJS, so `require` returns the
// bot's own instances.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
/** Node's module loader, with the internals the hook replaces (not in its types). */
const Module =
	/** @type {{ _load: Function, _resolveFilename: (...args: unknown[]) => string }} */ (
		/** @type {unknown} */ (require("node:module"))
	);

const built = path.join(__dirname, "..", "..", "..", "built", "src");
const sitegen = path.join(built, "bot", "site", "sitegen.js");

/**
 * From now on, `require` of the site generator (built/src/bot/site/sitegen.js) returns
 * `wrap(its exports)`.
 * @param {(exports: any) => any} wrap
 */
function onSitegen(wrap) {
	const load = Module._load;
	Module._load = function (request, parent, isMain) {
		const exports = load.apply(this, arguments);
		return Module._resolveFilename(request, parent, isMain) === sitegen
			? wrap(exports)
			: exports;
	};
}

/** Writes `value` as JSON to the file DUMP_OUT names, for run.ts to read. */
function writeDump(value) {
	const file = process.env.DUMP_OUT;
	if (!file) throw new Error("DUMP_OUT is not set");
	fs.writeFileSync(file, JSON.stringify(value));
}

module.exports = { built, onSitegen, writeDump };
