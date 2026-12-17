// The bot's REST client through the edge (src/edge/rest-proxy.ts): calls go to the edge's
// unix socket in INTERPUNCT_EDGE_SOCKET_DIR, and the edge adds the token. The bot process
// never has it. Calls are made by route through ./discord-rest.ts.

import { Agent, Dispatcher1Wrapper, FormData, type Dispatcher } from "undici";
import { REST, type RESTOptions } from "@discordjs/rest";
import { edgeSocketPath } from "../edge-protocol/socket-path";
import { env } from "../env";
import { botProcess } from "./bot-process";

/** Discord's global limit: requests a second for the whole bot (interaction answers aside). */
const GLOBAL_PER_SECOND = 50;

/**
 * An undici 8 dispatcher for an undici 6 caller (@discordjs/rest). The wrapper translates
 * undici 6's handler API; this also drops the `dispatcher` option that undici 6's request()
 * leaves in the options it dispatches, and copies a multipart body from Node's FormData
 * (which @discordjs/rest builds) into undici 8's: undici 8 refuses both.
 */
class Undici6Dispatcher extends Dispatcher1Wrapper {
	dispatch(
		opts: Dispatcher.DispatchOptions & { dispatcher?: unknown },
		handler: Dispatcher.DispatchHandler,
	): boolean {
		const { dispatcher: _, ...rest } = opts;
		const body: unknown = rest.body;
		if (body instanceof globalThis.FormData) {
			const form = new FormData();
			for (const [name, value] of body) form.append(name, value);
			rest.body = form;
		}
		return super.dispatch(rest, handler);
	}
}

/**
 * The REST client, through the edge. Without INTERPUNCT_EDGE_SOCKET_DIR (only `--gen-docs`,
 * which makes no calls) it has no edge to go to; EdgeGateway.connect() refuses to start then.
 */
export function createRest(): REST {
	const dir = env.edgeSocketDir;
	const rest = new REST({
		version: "10",
		// each bot process limits its own calls: an equal share of the bot's global limit
		globalRequestsPerSecond:
			env.testGlobalRequestsPerSecond ??
			Math.max(1, Math.floor(GLOBAL_PER_SECOND / botProcess().count)),
		...(dir
			? {
					// the host is ignored: the agent connects to the socket
					api: "http://interpunct-edge/api",
					// @discordjs/rest calls it through its own undici 6 (so it is an undici 6
					// Dispatcher to the type checker)
					agent: new Undici6Dispatcher(
						new Agent({
							connect: {
								socketPath: edgeSocketPath(dir, "rest"),
							},
						}),
					) as unknown as RESTOptions["agent"],
				}
			: {}),
	});
	// @discordjs/rest refuses to send without a token: the edge replaces this one
	return rest.setToken("token-held-by-the-edge");
}
