// The components editor (demo/ui/editor/page.ts) for the website, at /editor/: the bot's design
// links point there (src/bot/framework/design.ts EDITOR_URL), with the design code in the
// hash. Writes website/public/editor/ (git-ignored): the page, its styles and one bundled
// script. Part of `npm run website:build`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ui = path.join(root, "demo", "ui");
const out = path.join(root, "website", "public", "editor");

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

await build({
	entryPoints: [path.join(ui, "editor", "page.ts")],
	outfile: path.join(out, "editor.js"),
	bundle: true,
	format: "esm",
	jsx: "automatic",
	minify: true,
	define: { "process.env.NODE_ENV": '"production"' },
	logLevel: "warning",
});

// the page links them as the demo serves them (demo/static.ts): /ui/<name>
for (const [name, from] of [
	["discord.css", "discord.css"],
	["style.css", "style.css"],
	["editor.css", "editor/style.css"],
])
	fs.copyFileSync(path.join(ui, from), path.join(out, name));

// the demo serves these under /ui/; Discord's fonts are the demo's own (git-ignored), so the
// website's page uses its fallback fonts
const html = fs
	.readFileSync(path.join(ui, "editor", "index.html"), "utf-8")
	.replace(/\s*<link rel="stylesheet" href="\/fonts\/fonts\.css" \/>/, "")
	.replaceAll('"/ui/', '"/editor/');
if (html.includes('"/ui/') || html.includes('"/fonts/'))
	throw new Error(
		"build-editor: the editor's page links a file this doesn't copy",
	);
fs.writeFileSync(path.join(out, "index.html"), html);
console.log("the editor: " + path.relative(root, out));
