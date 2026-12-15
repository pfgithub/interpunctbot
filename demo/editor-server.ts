// `npm run editor`: the components v2 editor (demo/ui/editor/page.ts) on its own, without the
// demo's bots. The demo serves it too, at /editor.

import http from "node:http";
import { parseArgs } from "node:util";
import { serveStatic } from "./static.ts";

const { values } = parseArgs({ options: { port: { type: "string" } } });
const port = Number(values.port ?? 4322);

http.createServer((req, res) => {
	if (req.url === "/") {
		res.writeHead(302, { location: "/editor" }).end();
		return;
	}
	serveStatic(req, res);
}).listen(port, "127.0.0.1", () => {
	console.log(`the editor: http://127.0.0.1:${port}/editor`);
});
