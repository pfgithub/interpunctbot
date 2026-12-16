// Ports for servers a test starts on a fixed port (the bot's metrics, the edge's).

import fs from "node:fs";
import net from "node:net";

/**
 * A port for a server the bot or edge starts on a fixed port, free now. It is below the
 * kernel's ephemeral range, which `listen(0)` (every fake Discord) and outgoing connections
 * draw from, so nothing else in the test run can take it before the bot binds it (a port the
 * kernel picks and releases goes back to that range and is soon handed out again). Each
 * vitest worker has its own block of ports, and each call takes the next one.
 */
export async function freePort(): Promise<number> {
	if (portBlockStart === undefined) return kernelPickedPort();
	for (let tries = 0; tries < PORT_BLOCK; tries++) {
		const port = portBlockStart + (nextPort++ % PORT_BLOCK);
		if (await canListen(port)) return port;
	}
	throw new Error("freePort: no free port in this worker's block");
}

const PORT_BLOCK = 200;
const LOWEST_PORT = 10_000;
const portBlockStart = (() => {
	let ephemeralLow = 32768; // Linux's default
	try {
		ephemeralLow = Number(
			fs
				.readFileSync("/proc/sys/net/ipv4/ip_local_port_range", "utf8")
				.split(/\s+/)[0],
		);
	} catch {
		// not Linux: keep the default
	}
	const blocks = Math.floor((ephemeralLow - LOWEST_PORT) / PORT_BLOCK);
	// unreadable, or no room below the range: let the kernel pick (freePort's fallback)
	if (!(blocks >= 1)) return undefined;
	// The workers of one run share a parent (the vitest process) and have distinct pool ids,
	// so they get distinct blocks; the parent's pid moves separate runs on one machine apart.
	const slot = process.ppid * 7 + Number(process.env.VITEST_POOL_ID ?? 0);
	return LOWEST_PORT + (slot % blocks) * PORT_BLOCK;
})();
let nextPort = 0;

/** A port the kernel picks from the ephemeral range, free now (it can be reused soon). */
async function kernelPickedPort(): Promise<number> {
	const srv = net.createServer();
	await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
	const port = (srv.address() as net.AddressInfo).port;
	await new Promise((r) => srv.close(r));
	return port;
}

function canListen(port: number): Promise<boolean> {
	const srv = net.createServer();
	return new Promise((resolve) => {
		srv.once("error", () => resolve(false));
		srv.listen(port, "127.0.0.1", () => srv.close(() => resolve(true)));
	});
}
