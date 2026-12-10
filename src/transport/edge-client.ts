// The bot's side of the edge (src/edge): with INTERPUNCT_EDGE_SOCKET_DIR set, REST calls go
// to the edge's unix socket instead of discord.com. The edge adds the token.

import path from "path";
import { Agent } from "undici";

export function edgeSocketDir(): string | undefined {
	return process.env.INTERPUNCT_EDGE_SOCKET_DIR || undefined;
}

/** discord.js client options for REST through the edge, or undefined without an edge. */
export function edgeRestOptions(): { rest: { api: string, agent: Agent } } | undefined {
	const dir = edgeSocketDir();
	if (!dir) return undefined;
	return {
		rest: {
			// the host is ignored: the agent connects to the socket
			api: "http://interpunct-edge/api",
			agent: new Agent({ connect: { socketPath: path.join(dir, "rest.sock") } }),
		},
	};
}
