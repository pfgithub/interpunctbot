// Preloaded (node -r) into the bot by genDocs("registration") (run.ts), for
// tests/gen-docs/registration-order.test.ts. Builds the bot the way main.js does (createBot():
// nothing connects), writes what got registered, in registration order, and exits before
// main.js runs.
"use strict";
const path = require("node:path");
const { built, writeDump } = require("./preload-lib.cjs");

const bot = require(path.join(built, "bot", "app.js")).createBot();
const docs = bot.docs;
const registry = bot.framework.registry;
const out = {
	docs: [...docs.pages()].map((p) => p.path),
	commandHelp: docs.commands.flatMap((c) => (c.page ? [c.page.path] : [])),
	// the command framework's persistent element kinds (the games among them) and
	// custom_id prefixes
	elements: [...registry.elements.keys()],
	routes: [...registry.routes.keys()],
	// each command name's slash form (the first command with the name that has one)
	slashForms: docs.commands
		.filter((c) => c.slashPath && docs.slashCommandNamed(c.name) === c)
		.map((c) => [c.name, "/" + c.slashPath.join(" ")]),
	// an array: snapshots sort object keys, and this order is the sync order
	slash: [...bot.slashCommands],
};
writeDump(out);
process.exit(0);
