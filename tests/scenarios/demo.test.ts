// The demo (`npm run demo`, demo/README.md) runs: its server starts the bot against a
// fake Discord, serves the page and the components editor's bundle, and sends its state
// over the WebSocket. Everything else the demo shows is covered by the flows
// (flows.test.ts); this catches a demo that no longer starts.

import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import WebSocket from "ws";
import { Demo, PLAYGROUND } from "../../demo/server.ts";

const ROOT = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../..",
);

/** A port nothing listens on now. */
async function freePort(): Promise<number> {
	const server = net.createServer();
	await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
	const { port } = server.address() as net.AddressInfo;
	await new Promise((r) => server.close(r));
	return port;
}

describe("the demo", () => {
	it("starts the bot, serves the page and the editor, and sends its state", async () => {
		const demo = new Demo({
			sides: [{ label: "bot", ref: "test", root: ROOT }],
			restMs: 0,
			gatewayMs: 0,
		});
		try {
			await demo.start();
			await demo.load(PLAYGROUND, undefined);
			const url = await demo.listen(await freePort(), "127.0.0.1");

			const page = await fetch(url);
			expect(page.status).toBe(200);
			expect(await page.text()).toContain("<!doctype html>");
			const editor = await fetch(new URL("ui/editor.js", url));
			expect(editor.status).toBe(200);
			expect((await editor.text()).length).toBeGreaterThan(1000);

			const ws = new WebSocket(
				new URL("ws", url).href.replace("http", "ws"),
			);
			try {
				const state = await new Promise<{
					type: string;
					state: { sides: { status: string; commands: unknown[] }[] };
				}>((resolve, reject) => {
					ws.once("message", (raw: Buffer) =>
						resolve(JSON.parse(raw.toString()) as never),
					);
					ws.once("error", reject);
				});
				expect(state.type).toBe("state");
				expect(state.state.sides.map((s) => s.status)).toEqual([
					"ready",
				]);
				// the bot registered its slash commands with its fake Discord
				expect(state.state.sides[0]!.commands.length).toBeGreaterThan(
					10,
				);
			} finally {
				ws.close();
			}
		} finally {
			await demo.stop();
		}
	}, 120_000);
});
