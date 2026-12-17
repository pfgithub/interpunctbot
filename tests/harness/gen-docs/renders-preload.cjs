// Preloaded (node -r) into the bot by genDocs("renders") (run.ts), for
// tests/gen-docs/docs-output.test.ts. The site generator is given the bot's docs; once the
// website is generated and the process exits, writes every docs page as each place shows it
// (Discord for text and slash help, Markdown, plain text, slash descriptions).
"use strict";
const path = require("node:path");
const { built, onSitegen, writeDump } = require("./preload-lib.cjs");

let docs;
onSitegen((exports) => ({
	...exports,
	generateSite: (out, given, slashCommands) => {
		docs = given;
		return exports.generateSite(out, given, slashCommands);
	},
}));

process.on("exit", () => {
	if (!docs) return;
	const helpers = require(
		path.join(built, "bot", "framework", "docs", "helpers.js"),
	);
	const { renderNode } = require(
		path.join(built, "bot", "framework", "markup.js"),
	);
	const renders = {};
	for (const page of docs.pages()) {
		const out = {};
		for (const [part, text] of Object.entries({
			body: page.body,
			more: page.more,
			title: page.summaries.title,
			description: page.summaries.description,
			usage: page.summaries.usage,
		})) {
			if (text === undefined) continue;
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
			const discord = (slash, prefix) => (t) =>
				renderNode(
					helpers.toDiscord(docs, t, {
						slash,
						prefix,
						botMention: "@me",
					}),
				);
			out[part] = {
				text: render(discord(false, "ip!")),
				slash: render(discord(true, "!")),
				md: render((t) => helpers.toMarkdown(docs, t)),
				plain: render((t) =>
					helpers.toPlain(docs, t, (c) => "ip!" + c),
				),
				slashPlain: render((t) => helpers.slashPlainText(docs, t)),
			};
		}
		renders[page.path] = out;
	}
	writeDump(renders);
});
