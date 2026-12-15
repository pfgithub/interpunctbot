// Preloaded (node -r) into a bot started with --gen-docs by tests/scenarios/docs-output.test.ts.
// When the website is generated and the process exits, writes every docs page as each of
// the docs markup renderers shows it (Discord for text and slash help, Markdown, plain text)
// to RENDERS_OUT as JSON. The built modules are CommonJS, so `require` returns the bot's own
// instances.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const built = path.join(__dirname, "..", "..", "built", "src", "docs");
process.on("exit", () => {
	const { globalDocs } = require(path.join(built, "registry.js"));
	const discord = require(path.join(built, "markup", "discord.js"));
	const plain = require(path.join(built, "markup", "plain.js"));
	const renders = {};
	for (const [docsPath, page] of Object.entries(globalDocs)) {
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
					return "throws: " + e.message;
				}
			};
			out[part] = {
				text: render((t) =>
					discord.markupToDiscord(t, {
						slash: false,
						prefix: "ip!",
						atme: "@me",
					}),
				),
				slash: render((t) =>
					discord.markupToDiscord(t, {
						slash: true,
						prefix: "!",
						atme: "@me",
					}),
				),
				md: render((t) => discord.markupToMarkdown(t)),
				plain: render((t) => plain.markupToPlain(t, (c) => "ip!" + c)),
				slashPlain: render((t) => plain.slashPlainText(t)),
			};
		}
		renders[docsPath] = out;
	}
	fs.writeFileSync(process.env.RENDERS_OUT, JSON.stringify(renders));
});
