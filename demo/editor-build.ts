// The components editor (demo/ui/editor/) as the demo serves it (demo/static.ts) and the
// website builds it (scripts/build-editor.mjs): its React page bundled into one script, and
// the stylesheets its page links.

import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BuildOptions } from "esbuild";

const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), "ui");

/** esbuild's options for the editor's script; `mode` is React's (process.env.NODE_ENV). */
export function editorBuild(mode: "development" | "production"): BuildOptions {
	return {
		entryPoints: [path.join(UI, "editor", "page.ts")],
		bundle: true,
		format: "esm",
		jsx: "automatic",
		define: { "process.env.NODE_ENV": JSON.stringify(mode) },
	};
}

/** The editor page's stylesheets: the name it links them by under /ui/, and the file in demo/ui/. */
export const EDITOR_STYLES: readonly (readonly [string, string])[] = [
	["discord.css", "discord.css"],
	["style.css", "style.css"],
	["editor.css", "editor/style.css"],
];
