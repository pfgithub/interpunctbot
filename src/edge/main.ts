// interpunct-edge: the only process that holds the bot token (plans/modernization.md,
// "Token isolation", stage 2). It serves the bot over unix sockets:
//   rest.sock:    a REST proxy that adds the token to the bot's calls if the policy allows
//                 them (./rest-proxy.ts, ./policy.ts)
//   gateway.sock: the gateway shards, relayed to the bot processes (./gateway.ts)
//
// Configuration (environment):
//   CREDENTIALS_DIRECTORY/token  the bot token (systemd LoadCredential, production)
//   DISCORD_TOKEN                the bot token in development (scripts/dev.sh), without credentials
//   DISCORD_API_URL              upstream API base (default https://discord.com/api; tests: the fake)
//   INTERPUNCT_EDGE_SOCKET_DIR   directory for the sockets, created by the edge
//   LISTEN_FDS/LISTEN_FDNAMES    instead: systemd socket activation, fds named "rest", "gateway"
//   INTERPUNCT_EDGE_METRICS_PORT Prometheus metrics on 127.0.0.1:<port> (./metrics.ts); off without
//   INTERPUNCT_TOTAL_SHARDS      shard count (default: Discord's recommendation, GET /gateway/bot)
//   INTERPUNCT_EDGE_MENTION_CAP  pinging messages per channel per hour (default 60)
//   INTERPUNCT_EDGE_DEBUG        log every forwarded REST call's status and route (./rest-proxy.ts)
//
// Keep this process small: no bot code, no user-input parsing beyond JSON from the bot.

import fs from "fs";
import path from "path";
import type net from "net";
import { Policy } from "./policy";
import { createRestProxy } from "./rest-proxy";
import { createGatewayRelay } from "./gateway";
import { InteractionTracker } from "./interactions";
import { startEdgeMetrics } from "./metrics";
import { log } from "../log";
import { edgeSocketPath } from "./socket-path";

function readToken(): string {
	const dir = process.env.CREDENTIALS_DIRECTORY;
	const token = dir
		? fs.readFileSync(path.join(dir, "token"), "utf-8").trim()
		: process.env.DISCORD_TOKEN?.trim();
	delete process.env.DISCORD_TOKEN;
	if (!token)
		throw new Error(
			"edge: no token (the systemd credential `token`, or DISCORD_TOKEN in development)",
		);
	return token;
}

/** systemd socket activation: name → fd */
function inheritedSockets(): Map<string, number> {
	const res = new Map<string, number>();
	if (
		!process.env.LISTEN_FDS ||
		process.env.LISTEN_PID !== String(process.pid)
	)
		return res;
	const names = (process.env.LISTEN_FDNAMES ?? "").split(":");
	const n = +process.env.LISTEN_FDS;
	for (let i = 0; i < n; i++) res.set(names[i] ?? String(i), 3 + i);
	delete process.env.LISTEN_FDS;
	delete process.env.LISTEN_PID;
	delete process.env.LISTEN_FDNAMES;
	return res;
}

function listen(
	server: net.Server,
	name: string,
	fds: Map<string, number>,
): Promise<string> {
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		const fd = fds.get(name);
		if (fd !== undefined) {
			server.listen({ fd }, () => resolve(`fd ${fd}`));
			return;
		}
		const dir = process.env.INTERPUNCT_EDGE_SOCKET_DIR;
		if (!dir) {
			reject(
				new Error(
					`edge: no socket for ${name} (set INTERPUNCT_EDGE_SOCKET_DIR or use socket activation)`,
				),
			);
			return;
		}
		fs.mkdirSync(dir, { recursive: true, mode: 0o750 });
		const p = edgeSocketPath(dir, name);
		// a socket file left by an edge that didn't exit cleanly (a pipe has no file)
		if (process.platform !== "win32") fs.rmSync(p, { force: true });
		server.listen(p, () => resolve(p));
	});
}

async function main(): Promise<void> {
	const token = readToken();
	const upstream = (
		process.env.DISCORD_API_URL ?? "https://discord.com/api"
	).replace(/\/$/, "");
	const policy = new Policy({
		mentionCap: process.env.INTERPUNCT_EDGE_MENTION_CAP
			? +process.env.INTERPUNCT_EDGE_MENTION_CAP
			: undefined,
	});
	setInterval(() => policy.sweep(), 5 * 60_000).unref();
	const fds = inheritedSockets();
	if (process.env.INTERPUNCT_EDGE_METRICS_PORT) {
		startEdgeMetrics(+process.env.INTERPUNCT_EDGE_METRICS_PORT);
		log.info(
			`edge: metrics on 127.0.0.1:${process.env.INTERPUNCT_EDGE_METRICS_PORT}`,
		);
	}

	// the relay sees interactions arrive, the proxy sees their responses leave
	const interactions = new InteractionTracker();
	const rest = createRestProxy({ upstream, token, policy, interactions });
	const restAt = await listen(rest.server, "rest", fds);
	const gateway = createGatewayRelay({
		token,
		upstream,
		totalShards: process.env.INTERPUNCT_TOTAL_SHARDS
			? +process.env.INTERPUNCT_TOTAL_SHARDS
			: undefined,
		interactions,
	});
	const gatewayAt = await listen(gateway.server, "gateway", fds);
	log.info(`edge: gateway relay listening on ${gatewayAt}`);
	log.info(`edge: REST proxy listening on ${restAt}`);

	const shutdown = () => {
		rest.server.close();
		gateway.server.close();
		process.exit(0);
	};
	process.on("SIGTERM", shutdown);
	process.on("SIGINT", shutdown);
}

main().catch((e: unknown) => {
	log.error("edge: could not start", { err: e });
	process.exit(1);
});
