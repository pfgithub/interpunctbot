#!/usr/bin/env node
// SSH ProxyCommand for a Claude Code cloud session: carries stdin/stdout over a WebSocket
// (wss://DOMAIN/ssh-tunnel/), through the session's HTTPS proxy when HTTPS_PROXY is set.
// The server side is websockify behind Caddy (nix/agent-access.nix, or
// scripts/agent/rescue-access.sh on a rescue system), which forwards to the machine's own sshd.
//
//   ssh -o ProxyCommand="node scripts/agent/ws-proxycommand.mjs wss://DOMAIN/ssh-tunnel/" root@DOMAIN
//
// Uses the repository's `ws` dependency (run `npm ci` first).
import http from "node:http";
import tls from "node:tls";
import net from "node:net";
import WebSocket from "ws";

const target = new URL(process.argv[2] ?? "");
if (!/^wss?:$/.test(target.protocol)) {
	console.error("usage: ws-proxycommand.mjs wss://host/path/");
	process.exit(2);
}
const secure = target.protocol === "wss:";
const port = Number(target.port || (secure ? 443 : 80));
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;

function rawSocket() {
	return new Promise((resolve, reject) => {
		if (!proxy) {
			const s = net.connect(port, target.hostname, () => resolve(s));
			s.once("error", reject);
			return;
		}
		const p = new URL(proxy);
		const req = http.request({
			host: p.hostname,
			port: p.port,
			method: "CONNECT",
			path: `${target.hostname}:${port}`,
		});
		req.once("connect", (res, s) =>
			res.statusCode === 200
				? resolve(s)
				: reject(new Error(`proxy CONNECT: ${res.statusCode}`)),
		);
		req.once("error", reject);
		req.end();
	});
}

const raw = await rawSocket();
const sock = secure
	? await new Promise((resolve, reject) => {
			const t = tls.connect(
				{ socket: raw, servername: target.hostname },
				() => resolve(t),
			);
			t.once("error", reject);
		})
	: raw;

const ws = new WebSocket(target, ["binary"], {
	createConnection: () => sock,
	perMessageDeflate: false,
});
ws.binaryType = "nodebuffer";
ws.on("open", () => {
	process.stdin.on("data", (d) => ws.send(d));
	process.stdin.on("end", () => ws.close());
});
// binaryType "nodebuffer": each message is one Buffer
ws.on("message", (d) => process.stdout.write(/** @type {Buffer} */ (d)));
ws.on("close", () => process.exit(0));
ws.on("error", (e) => {
	console.error(`ws-proxycommand: ${e.message}`);
	process.exit(1);
});
