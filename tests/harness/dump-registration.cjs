// Preloaded (node -r) into a bot started with --gen-docs by tests/scenarios/registration-order.test.ts.
// After every module has loaded and the docs registry has closed registration (its first
// timer tick), writes what got registered, in registration order, to REGISTRATION_OUT as
// JSON and exits before the docs are generated. The built modules are CommonJS, so
// `require` returns the same instances the bot loaded.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const built = path.join(__dirname, "..", "..", "built");
setTimeout(() => {
	setTimeout(() => {
		const docs = require(path.join(built, "src", "docs", "registry.js"));
		const scm = require(path.join(built, "src", "SlashCommandManager.js"));
		const sf = require(path.join(built, "src", "docs", "slashforms.js"));
		const fw = require(
			path.join(built, "src", "bot", "framework", "runtime.js"),
		).framework;
		const out = {
			docs: Object.keys(docs.globalDocs),
			commandHelp: Object.keys(docs.globalCommandHelp),
			// the command framework's persistent element kinds (the games among them) and
			// custom_id prefixes
			elements: [...fw.registry.elements.keys()],
			routes: [...fw.registry.routes.keys()],
			slashForms: [...sf.slashFormOfTextCommand.entries()],
			// an array: snapshots sort object keys, and this order is the sync order
			slash: Object.entries(scm.registeredSlashCommands()),
		};
		fs.writeFileSync(process.env.REGISTRATION_OUT, JSON.stringify(out));
		process.exit(0);
	}, 0);
}, 0);
