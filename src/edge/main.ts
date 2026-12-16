// interpunct-edge: the only process that holds the bot token (plans/security.md,
// "Token isolation"). It serves the bot over unix sockets:
//   rest.sock:    a REST proxy that adds the token to the bot's calls if the policy allows
//                 them (./rest-proxy.ts, ./policy.ts)
//   gateway.sock: the gateway shards, relayed to the bot processes (./gateway.ts)
//
// Configuration: the environment (src/env.ts): the token (the systemd credential `token`,
// or DISCORD_TOKEN in development), the upstream API, the socket directory or systemd's
// socket activation (fds named "rest" and "gateway"), the metrics port, the shard count,
// the mention cap and REST debug logging.
//
// Keep this process small: no bot code, no user-input parsing beyond JSON from the bot.

import fs from "fs";
import path from "path";
import type net from "net";
import { Policy } from "./policy";
import { createRestProxy } from "./rest-proxy";
import { createGatewayRelay } from "./gateway";
import { InteractionTracker } from "./interactions";
import { startEdgeMetrics } from "./edge-metrics";
import { logger } from "../observability/log";
import { edgeSocketPath } from "../edge-protocol/socket-path";
import type { EdgeSocketName } from "../edge-protocol/protocol";
import { env } from "../env";
import { logUnhandledRejections, onShutdown } from "../lib/shutdown";
import { testEvent } from "../observability/test-events";
import { MINUTE, SECOND } from "../lib/time-units";
import { every } from "../lib/every";

const log = logger("edge");

/** How long the edge may take to close its sockets when it is stopped before it exits anyway. */
const STOP_TIMEOUT_MS = 5 * SECOND;

function readToken(): string {
	const dir = env.credentialsDirectory;
	const fromEnv = env.takeDiscordToken()?.trim();
	const token = dir
		? fs.readFileSync(path.join(dir, "token"), "utf-8").trim()
		: fromEnv;
	if (!token)
		throw new Error(
			"edge: no token (the systemd credential `token`, or DISCORD_TOKEN in development)",
		);
	return token;
}

/** systemd socket activation: name → fd */
function inheritedSockets(): Map<string, number> {
	const res = new Map<string, number>();
	// the first passed fd is 3
	(env.takeListenFds(process.pid) ?? []).forEach((name, i) =>
		res.set(name, 3 + i),
	);
	return res;
}

function listen(
	server: net.Server,
	name: EdgeSocketName,
	fds: Map<string, number>,
): Promise<string> {
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		const fd = fds.get(name);
		if (fd !== undefined) {
			server.listen({ fd }, () => resolve(`fd ${fd}`));
			return;
		}
		const dir = env.edgeSocketDir;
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
	logUnhandledRejections();
	const token = readToken();
	const upstream = env.discordApiUrl.replace(/\/$/, "");
	// the relay sees interactions arrive, the proxy sees their responses leave; the policy
	// caps an interaction's pings in the channel it was used in
	const interactions = new InteractionTracker();
	const policy = new Policy({
		mentionCap: env.edgeMentionCap,
		pictureTests: env.pictureTests,
		interactionChannel: (t) => interactions.channelOf(t),
	});
	every(5 * MINUTE, () => policy.sweep());
	const fds = inheritedSockets();
	const metricsPort = env.edgeMetricsPort;
	if (metricsPort) {
		startEdgeMetrics(metricsPort);
		log.info("metrics listening", { port: metricsPort });
	}

	const rest = createRestProxy({
		upstream,
		token,
		policy,
		interactions,
		debug: env.edgeDebug,
	});
	const restAt = await listen(rest.server, "rest", fds);
	const gateway = createGatewayRelay({
		token,
		upstream,
		totalShards: env.totalShards,
		interactions,
	});
	const gatewayAt = await listen(gateway.server, "gateway", fds);
	log.info("gateway relay listening", { at: gatewayAt });
	log.info("REST proxy listening", { at: restAt });
	testEvent({ event: "edgeListening" });

	onShutdown(
		"edge",
		() => {
			rest.server.close();
			gateway.server.close();
		},
		STOP_TIMEOUT_MS,
	);
}

main().catch((e: unknown) => {
	log.error("could not start", { err: e });
	process.exit(1);
});
