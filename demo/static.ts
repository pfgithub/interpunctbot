// The demo UI's files (demo/server.ts, and the standalone editor: demo/editor.ts): the
// browser gets the TypeScript with its types stripped.

import fs from "node:fs";
import type http from "node:http";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEMO = path.dirname(fileURLToPath(import.meta.url));

/** Files the browser may load: the UI, and the flow modules it shares with the server. */
const STATIC = new Map([
	["/", "ui/index.html"],
	["/ui/style.css", "ui/style.css"],
	["/ui/app.ts", "ui/app.ts"],
	["/ui/render.ts", "ui/render.ts"],
	["/ui/markdown.ts", "ui/markdown.ts"],
	["/ui/playback.ts", "ui/playback.ts"],
	["/editor", "ui/editor.html"],
	["/ui/editor.ts", "ui/editor.ts"],
	["/ui/editor.css", "ui/editor.css"],
	["/ui/share.ts", "ui/share.ts"],
	["/flow/view.ts", "flow/view.ts"],
	["/flow/flow.ts", "flow/flow.ts"],
	["/flow/slash.ts", "flow/slash.ts"],
]);
const TYPES = new Map([
	[".html", "text/html; charset=utf-8"],
	[".css", "text/css; charset=utf-8"],
	[".ts", "text/javascript; charset=utf-8"],
]);

/** Discord's fonts, if `npm run demo:fonts` put them in demo/fonts/ (git-ignored). */
function serveFont(url: string, res: http.ServerResponse): boolean {
	const name = /^\/fonts\/([a-z0-9-]+\.(?:woff2|css))$/.exec(url)?.[1];
	if (!name) return false;
	const file = path.join(DEMO, "fonts", name);
	if (!fs.existsSync(file)) {
		// no fonts: an empty stylesheet, and the page falls back to Noto Sans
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

/** Libraries the page loads, from node_modules. */
const VENDOR = new Map([
	["/vendor/sortable.js", "sortablejs/modular/sortable.esm.js"],
]);

export function serveStatic(
	req: http.IncomingMessage,
	res: http.ServerResponse,
) {
	const url = new URL(req.url ?? "/", "http://localhost").pathname;
	if (serveFont(url, res)) return;
	const vendor = VENDOR.get(url);
	if (vendor) {
		res.writeHead(200, {
			"content-type": "text/javascript; charset=utf-8",
		}).end(
			fs.readFileSync(
				path.join(DEMO, "..", "node_modules", vendor),
				"utf8",
			),
		);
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
