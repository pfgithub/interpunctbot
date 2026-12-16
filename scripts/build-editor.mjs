// The components editor (demo/ui/editor/page.ts) for the website, at /editor/: the bot's design
// links point there (src/bot/framework/design.ts EDITOR_URL), with the design code in the
// hash. Writes website/public/editor/ (git-ignored): the page, its styles and one bundled
// script. Part of `npm run website:build`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { EDITOR_STYLES, editorBuild } from "../demo/editor-build.mts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ui = path.join(root, "demo", "ui");
const out = path.join(root, "website", "public", "editor");

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

await build({
	...editorBuild("production"),
	outfile: path.join(out, "editor.js"),
	minify: true,
	logLevel: "warning",
});

// the page links them as the demo serves them (demo/static.ts): /ui/<name>
for (const [name, from] of EDITOR_STYLES)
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
