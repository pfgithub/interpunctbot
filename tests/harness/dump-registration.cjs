// Preloaded (node -r) into a bot started with --gen-docs by tests/scenarios/registration-order.test.ts.
// Builds the bot the way main.js does (createBot(): nothing connects), writes what got
// registered, in registration order, to REGISTRATION_OUT as JSON and exits before main.js
// runs. The built modules are CommonJS, so `require` returns the instances createBot filled.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const built = path.join(__dirname, "..", "..", "built", "src");
const bot = require(path.join(built, "bot", "app.js")).createBot();
const docs = require(path.join(built, "docs", "registry.js"));
const sf = require(path.join(built, "docs", "slash-forms.js"));
const registry = bot.framework.registry;
const out = {
	docs: Object.keys(docs.globalDocs),
	commandHelp: Object.keys(docs.globalCommandHelp),
	// the command framework's persistent element kinds (the games among them) and
	// custom_id prefixes
	elements: [...registry.elements.keys()],
	routes: [...registry.routes.keys()],
	slashForms: [...sf.slashFormOfTextCommand.entries()],
	// an array: snapshots sort object keys, and this order is the sync order
	slash: Object.entries(bot.slashCommands),
};
fs.writeFileSync(process.env.REGISTRATION_OUT, JSON.stringify(out));
process.exit(0);
