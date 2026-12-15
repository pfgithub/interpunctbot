// The demo page's files (demo/static.ts): the browser loads /ui/app.ts and, through it,
// every module it imports by URL, so each of them has to be served.

import type http from "node:http";
import { describe, expect, it } from "vitest";
import { serveStatic } from "../../../demo/static";

/** What serveStatic answers for `url`: its status and body. */
function get(url: string): { status: number; body: string } {
	let status = 0;
	let body = "";
	const res = {
		writeHead(s: number) {
			status = s;
			return res;
		},
		end(b?: string | Buffer) {
			body = b === undefined ? "" : String(b);
			return res;
		},
	};
	serveStatic(
		{ url } as unknown as http.IncomingMessage,
		res as unknown as http.ServerResponse,
	);
	return { status, body };
}

/** The URLs a served module imports (static imports only; types are stripped already). */
function importsOf(url: string, body: string): string[] {
	const specs = [
		...body.matchAll(/^\s*(?:import|export)\s[^;]*?from\s*"([^"]+)"/gm),
	].map((m) => m[1]!);
	return specs.map((s) => new URL(s, `http://demo${url}`).pathname);
}

describe("the demo page's files", () => {
	it("KNOWN BUG: serves /ui/app.ts and every module it imports, directly or not, except two", () => {
		const seen = new Map<string, number>();
		const queue = ["/ui/app.ts"];
		while (queue.length) {
			const url = queue.shift()!;
			if (seen.has(url)) continue;
			const { status, body } = get(url);
			seen.set(url, status);
			if (status === 200) queue.push(...importsOf(url, body));
		}
		const missing = [...seen].filter(([, s]) => s !== 200).map(([u]) => u);
		// the page stops at the first: it never starts
		expect(missing).toEqual([
			"/ui/captions.ts",
			"/src/bot/framework/design-code.ts",
		]);
		expect(seen.size).toBeGreaterThan(5);
	});
});
