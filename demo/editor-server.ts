// `npm run demo -- --editor` (main.ts): the components v2 editor (demo/ui/editor/page.ts) on
// its own, without the demo's bots. The demo serves it too, at /editor.

import http from "node:http";
import { serveStatic } from "./static.ts";

/** Serves the editor alone on `port`. */
export function serveEditor(port: number): void {
	http.createServer((req, res) => {
		if (req.url === "/") {
			res.writeHead(302, { location: "/editor" }).end();
			return;
		}
		serveStatic(req, res);
	}).listen(port, "127.0.0.1", () => {
		console.log(`the editor: http://127.0.0.1:${port}/editor`);
	});
}
