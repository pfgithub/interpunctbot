// Preloaded (node -r) into a bot started with --gen-docs by tests/scenarios/registration-order.test.ts.
// Builds the bot the way main.js does (createBot(): nothing connects), writes what got
// registered, in registration order, to REGISTRATION_OUT as JSON and exits before main.js
// runs. The built modules are CommonJS, so `require` returns the instances createBot filled.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const built = path.join(__dirname, "..", "..", "built", "src");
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
	slash: Object.entries(bot.slashCommands),
};
const file = process.env.REGISTRATION_OUT;
if (!file) throw new Error("REGISTRATION_OUT is not set");
fs.writeFileSync(file, JSON.stringify(out));
process.exit(0);
