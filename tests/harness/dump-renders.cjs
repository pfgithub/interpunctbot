// Preloaded (node -r) into a bot started with --gen-docs by tests/scenarios/docs-output.test.ts.
// The site generator is given the bot's docs; once the website is generated and the process
// exits, writes every docs page as each of the docs markup renderers shows it (Discord for
// text and slash help, Markdown, plain text) to RENDERS_OUT as JSON. The built modules are
// CommonJS, so `require` returns the bot's own instances.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
/** Node's module loader, with the internals these hooks replace (not in its types). */
const Module =
	/** @type {{ _load: Function, _resolveFilename: (...args: unknown[]) => string }} */ (
		/** @type {unknown} */ (require("node:module"))
	);

const built = path.join(__dirname, "..", "..", "built", "src", "bot");
const sitegen = path.join(built, "site", "sitegen.js");

let docs;
const load = Module._load;
Module._load = function (request, parent, isMain) {
	const exports = load.apply(this, arguments);
	if (Module._resolveFilename(request, parent, isMain) !== sitegen)
		return exports;
	return {
		...exports,
		generateSite: (out, given, slashCommands) => {
			docs = given;
			return exports.generateSite(out, given, slashCommands);
		},
	};
};

process.on("exit", () => {
	if (!docs) return;
	const discord = require(
		path.join(built, "framework", "docs", "markup", "discord.js"),
	);
	const plain = require(
		path.join(built, "framework", "docs", "markup", "plain.js"),
	);
	const renders = {};
	for (const page of docs.pages()) {
		const docsPath = page.path;
		const out = {};
		for (const [part, text] of Object.entries({
			body: page.body,
			title: page.summaries.title,
			description: page.summaries.description,
			usage: page.summaries.usage,
		})) {
			if (typeof text !== "string") continue;
			const render = (fn) => {
				try {
					return fn(text);
				} catch (e) {
					return (
						"throws: " +
						(e instanceof Error ? e.message : String(e))
					);
				}
			};
			out[part] = {
				text: render((t) =>
					discord.markupToDiscord(docs, t, {
						slash: false,
						prefix: "ip!",
						botMention: "@me",
					}),
				),
				slash: render((t) =>
					discord.markupToDiscord(docs, t, {
						slash: true,
						prefix: "!",
						botMention: "@me",
					}),
				),
				md: render((t) => discord.markupToMarkdown(docs, t)),
				plain: render((t) =>
					plain.markupToPlain(docs, t, (c) => "ip!" + c),
				),
				slashPlain: render((t) => plain.slashPlainText(docs, t)),
			};
		}
		renders[docsPath] = out;
	}
	const file = process.env.RENDERS_OUT;
	if (!file) throw new Error("RENDERS_OUT is not set");
	fs.writeFileSync(file, JSON.stringify(renders));
});
