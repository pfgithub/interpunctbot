// The demo UI's files (demo/server.ts, and the standalone editor: demo/editor-server.ts): the
// browser gets the TypeScript with its types stripped. The editor uses React and dragology,
// so it is bundled (esbuild) on each request.

import fs from "node:fs";
import type http from "node:http";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const DEMO = path.dirname(fileURLToPath(import.meta.url));

/** Files the browser may load: the UI, and the flow modules it shares with the server. */
const STATIC = new Map([
	["/", "ui/index.html"],
	["/ui/discord.css", "ui/discord.css"],
	["/ui/style.css", "ui/style.css"],
	["/ui/app.ts", "ui/app.ts"],
	["/ui/render.ts", "ui/render.ts"],
	["/ui/markdown.ts", "ui/markdown.ts"],
	["/ui/playback.ts", "ui/playback.ts"],
	["/editor", "ui/editor/index.html"],
	["/ui/editor.css", "ui/editor/style.css"],
	["/ui/share.ts", "ui/share.ts"],
	["/ui/captions.ts", "ui/captions.ts"],
	// share.ts' DESIGN_PREFIX: the file imports nothing, so the browser can load it as it is
	[
		"/src/bot/framework/design-code.ts",
		"../src/bot/framework/design-code.ts",
	],
	["/sim/flow/view.ts", "../sim/flow/view.ts"],
	["/sim/flow/format.ts", "../sim/flow/format.ts"],
	["/sim/flow/slash.ts", "../sim/flow/slash.ts"],
]);
const TYPES = new Map([
	[".html", "text/html; charset=utf-8"],
	[".css", "text/css; charset=utf-8"],
	[".ts", "text/javascript; charset=utf-8"],
]);

/** Discord's fonts, if `npm run demo -- --fonts` put them in demo/fonts/ (git-ignored). */
function serveFont(url: string, res: http.ServerResponse): boolean {
	const name = /^\/fonts\/([a-z0-9-]+\.(?:woff2|css))$/.exec(url)?.[1];
	if (!name) return false;
	const file = path.join(DEMO, "fonts", name);
	if (!fs.existsSync(file)) {
		// no fonts: an empty stylesheet, and the page falls back to Arial
		res.writeHead(name.endsWith(".css") ? 200 : 404, {
			"content-type": "text/css; charset=utf-8",
		}).end("");
		return true;
	}
	res.writeHead(200, {
		"content-type": name.endsWith(".css")
			? "text/css; charset=utf-8"
			: "font/woff2",
		"cache-control": "no-store",
	});
	res.end(fs.readFileSync(file));
	return true;
}

/** The bot's own emojis (config/emojis/images), which it sends with id 0 in the demo. */
function serveEmoji(url: string, res: http.ServerResponse): boolean {
	const name = /^\/emojis\/(\w+\.(?:png|gif))$/.exec(url)?.[1];
	if (!name) return false;
	const file = path.join(DEMO, "..", "config", "emojis", "images", name);
	if (!fs.existsSync(file)) {
		res.writeHead(404).end();
		return true;
	}
	res.writeHead(200, {
		"content-type": name.endsWith(".gif") ? "image/gif" : "image/png",
	});
	res.end(fs.readFileSync(file));
	return true;
}

/** The editor's script: demo/ui/editor/page.ts and what it imports, in one file. */
async function editorBundle(res: http.ServerResponse): Promise<void> {
	try {
		const out = await build({
			entryPoints: [path.join(DEMO, "ui", "editor", "page.ts")],
			bundle: true,
			format: "esm",
			jsx: "automatic",
			write: false,
			sourcemap: "inline",
			define: { "process.env.NODE_ENV": '"development"' },
			logLevel: "silent",
		});
		res.writeHead(200, {
			"content-type": "text/javascript; charset=utf-8",
			"cache-control": "no-store",
		}).end(out.outputFiles[0]!.text);
	} catch (e) {
		res.writeHead(500, { "content-type": "text/plain; charset=utf-8" }).end(
			String(e),
		);
	}
}

export function serveStatic(
	req: http.IncomingMessage,
	res: http.ServerResponse,
) {
	const url = new URL(req.url ?? "/", "http://localhost").pathname;
	if (serveFont(url, res)) return;
	if (serveEmoji(url, res)) return;
	if (url === "/ui/editor.js") {
		void editorBundle(res);
		return;
	}
	const file = STATIC.get(url);
	if (!file) {
		res.writeHead(404).end("not found");
		return;
	}
	let body = fs.readFileSync(path.join(DEMO, file), "utf8");
	const ext = path.extname(file);
	// the UI is TypeScript: the browser gets it with the types stripped
	if (ext === ".ts") body = stripTypeScriptTypes(body);
	res.writeHead(200, {
		"content-type": TYPES.get(ext),
		"cache-control": "no-store",
	});
	res.end(body);
}
