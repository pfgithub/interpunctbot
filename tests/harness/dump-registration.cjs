// Preloaded (node -r) into a bot started with --gen-docs by tests/scenarios/registration-order.test.ts.
// After every module has loaded and the old router has closed registration (its first
// timer tick), writes what got registered, in registration order, to REGISTRATION_OUT as
// JSON and exits before the docs are generated. The built modules are CommonJS, so
// `require` returns the same instances the bot loaded.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const built = path.join(__dirname, "..", "..", "built");
setTimeout(() => {
	setTimeout(() => {
		const nr = require(path.join(built, "src", "NewRouter.js"));
		const scm = require(path.join(built, "src", "SlashCommandManager.js"));
		const sf = require(path.join(built, "src", "slashforms.js"));
		const fw = require(
			path.join(built, "src", "bot", "framework", "runtime.js"),
		).framework;
		const out = {
			commands: Object.entries(nr.globalCommandNS).map(
				([name, c]) => `${name} → ${c.command} ${c.docsPath}`,
			),
			docs: Object.keys(nr.globalDocs),
			commandHelp: Object.keys(nr.globalCommandHelp),
			interactionHandlers: Object.keys(nr.ginteractionhandler),
			modalHandlers: Object.keys(nr.gmodalhandler),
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
