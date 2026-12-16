// The edge's REST proxy: an HTTP server on a unix socket that forwards the bot's
// Discord REST calls, adding the bot token, if they pass the policy (./policy.ts).
//
// It's transparent otherwise: status, body and the rate-limit headers go back unchanged,
// so each bot process's @discordjs/rest does its own rate limiting from them.
//
// Metrics: Discord's response time per route template, refusals per route, and the
// interaction callbacks' outcome for the latency tracker (./interactions.ts).

import http from "http";
import { performance } from "node:perf_hooks";
import { Agent, request, type Dispatcher } from "undici";
import type { Policy } from "./policy";
import { normalizePath, splitUrl, upstreamUrl } from "./request-url";
import {
	mediaType,
	readMultipart,
	writeMultipart,
	type Multipart,
} from "./multipart";
import * as metrics from "./edge-metrics";
import { REFUSED_HEADER, type RestRefusal } from "../edge-protocol/protocol";
import type { InteractionTracker } from "./interactions";
import { logger, type Logger } from "../observability/log";
import type { MatchedRoute, RouteKey } from "../edge-protocol/discord-routes";
import { testEvent } from "../observability/test-events";
import { isRecord } from "../lib/is-record";
import { MINUTE } from "../lib/time-units";

/**
 * Connections to Discord: HTTP/1.1, as the rest of the bot's REST stack (@discordjs/rest)
 * speaks it; undici would otherwise negotiate HTTP/2 with discord.com.
 */
const upstreamAgent = new Agent({ allowH2: false });

/** The interaction callback: the latency tracker follows its outcome (./interactions.ts). */
const CALLBACK_ROUTE: RouteKey =
	"POST /interactions/:interaction/:token/callback";

const MAX_BODY = 26 * 1024 * 1024; // Discord's upload limit is 25 MiB (non-boosted: less)

// hop-by-hop and recomputed headers: not forwarded in either direction
const DROP_HEADERS = new Set([
	"host",
	"connection",
	"keep-alive",
	"transfer-encoding",
	"te",
	"trailer",
	"upgrade",
	"proxy-authorization",
	"proxy-connection",
	"content-length",
	"authorization",
]);

export type RestProxyOptions = {
	/** e.g. https://discord.com/api (no trailing slash, no version) */
	upstream: string;
	token: string;
	policy: Policy;
	log?: Logger;
	/** Logs every forwarded call's status and route (INTERPUNCT_EDGE_DEBUG). */
	debug?: boolean;
	/** Shared with the gateway relay, which sees the interactions arrive. */
	interactions?: InteractionTracker;
};

/** What the proxy's steps share: its options and its logger. */
type Proxy = { opts: RestProxyOptions; log: Logger };

export function createRestProxy(opts: RestProxyOptions): {
	server: http.Server;
} {
	const p: Proxy = { opts, log: opts.log ?? logger("edge proxy") };
	const server = http.createServer((req, res) => {
		handle(p, req, res).catch((e: unknown) => {
			p.log.error("proxying failed", { err: e });
			if (!res.headersSent) answerEdgeError(res, 502, "upstream error");
			else res.destroy();
		});
	});
	return { server };
}

/**
 * Refuses a request: `refusal` is its class (the metric's label and REFUSED_HEADER),
 * `reason` what is logged. Counted and logged under the route's template, or `_unmatched`
 * for a route the policy doesn't allow (`shown` is then its path without ids).
 */
function refuse(
	p: Proxy,
	res: http.ServerResponse,
	refusal: RestRefusal,
	reason: string,
	route: MatchedRoute | { method: string; shown: string },
): void {
	const matched = "template" in route;
	metrics.refused.inc({
		reason: refusal,
		method: matched ? route.method : "_unmatched",
		route: matched ? route.template : "_unmatched",
	});
	const where = {
		method: route.method,
		route: matched ? route.template : route.shown,
	};
	p.log.warn("refused", { reason, ...where });
	testEvent({ event: "edgeRefused", where: "proxy", reason, ...where });
	// a refused initial response counts as `refused`, not later as `unanswered`
	if (matched && route.key === CALLBACK_ROUTE)
		// the callback route has an :interaction param
		p.opts.interactions?.refused(route.params.get("interaction")!);
	answerRefused(res, refusal, reason);
}

/** One request from the bot: refused, or forwarded to Discord and its answer passed back. */
async function handle(
	p: Proxy,
	req: http.IncomingMessage,
	res: http.ServerResponse,
): Promise<void> {
	const method = (req.method ?? "GET").toUpperCase();
	const { rawPath, query } = splitUrl(req.url ?? "/");
	const path = normalizePath(rawPath);
	const url =
		path === undefined
			? undefined
			: upstreamUrl(p.opts.upstream, rawPath, path, query);
	if (path === undefined || url === undefined) {
		req.resume();
		return refuse(p, res, "route", "route not allowed", {
			method,
			shown: "(bad path)",
		});
	}
	const m = p.opts.policy.match(method, path);
	if (!m) {
		req.resume();
		return refuse(p, res, "route", "route not allowed", {
			method,
			shown: pathForLog(path),
		});
	}
	const read = await readBody(req);
	if (read.tooLarge) return refuse(p, res, "body", "body too large", m);
	if (!p.opts.policy.countAgainstCap(m))
		return refuse(p, res, "rate", "rate cap", m);
	const checked =
		m.info.message && read.body
			? checkMessageBody(
					p,
					m,
					read.body,
					String(req.headers["content-type"] ?? ""),
				)
			: {
					body: read.body,
					contentType: undefined,
					callbackType: undefined,
				};
	if ("refused" in checked)
		return refuse(p, res, checked.refused, checked.reason, m);

	const headers = forwardedHeaders(req.headers);
	// the bot sends a placeholder token; requests without Authorization (interaction
	// tokens) stay without it
	if (req.headers.authorization && !m.info.noAuth)
		headers.authorization = "Bot " + p.opts.token;
	const { body } = checked;
	if (body) headers["content-length"] = String(body.length);
	if (checked.contentType) headers["content-type"] = checked.contentType;
	const up = await forward(p, m, url, headers, body);
	if (m.key === CALLBACK_ROUTE)
		// the callback route has an :interaction param
		p.opts.interactions?.responded(m.params.get("interaction")!, {
			callbackType: checked.callbackType,
			status: up.status,
			code: up.status >= 400 ? errorCode(up.body) : undefined,
		});
	res.writeHead(up.status, {
		...up.headers,
		"content-length": String(up.body.length),
	});
	res.end(up.body);
}

/**
 * A message body (JSON or multipart) through the policy's mention rules: the body as it
 * goes on, with its Content-Type (the edge's, not the bot's) and the interaction
 * callback's type, or why it's refused.
 */
function checkMessageBody(
	p: Proxy,
	m: MatchedRoute,
	body: Buffer,
	contentType: string,
):
	| { body: Buffer; contentType: string; callbackType: unknown }
	| { refused: RestRefusal; reason: string } {
	const type = mediaType(contentType);
	let payload: unknown;
	let multipart: Multipart | undefined;
	if (type?.essence === "application/json") {
		try {
			payload = JSON.parse(body.toString("utf8"));
		} catch {
			return { refused: "body", reason: "bad json" };
		}
	} else if (type?.essence === "multipart/form-data") {
		const boundary = type.params.get("boundary");
		multipart = boundary ? readMultipart(body, boundary) : undefined;
		if (!multipart) return { refused: "body", reason: "bad multipart" };
		payload = multipart.payload;
	} else return { refused: "body", reason: "unexpected content type" };

	const callbackType =
		m.key === CALLBACK_ROUTE && isRecord(payload)
			? payload.type
			: undefined;
	// files only: no message to check
	if (multipart && !multipart.parts.some((x) => x.isPayload)) {
		const out = writeMultipart(multipart, undefined);
		return out
			? { ...out, callbackType }
			: { refused: "body", reason: "bad multipart" };
	}
	const verdict = p.opts.policy.checkMessage(m, payload);
	if (!verdict.ok) return { refused: "mention", reason: verdict.reason };
	if (verdict.pingsDropped) pingsCapped(p, m);
	const out = multipart
		? writeMultipart(multipart, verdict.body)
		: {
				body: Buffer.from(JSON.stringify(verdict.body), "utf8"),
				contentType: "application/json",
			};
	if (!out) return { refused: "body", reason: "bad multipart" };
	return { ...out, callbackType };
}

/** The policy dropped a message's pings at the mention cap. */
function pingsCapped(p: Proxy, m: MatchedRoute): void {
	metrics.mentionsCapped.inc();
	p.log.info("mention cap reached, pings dropped", {
		method: m.method,
		route: m.template,
	});
	testEvent({
		event: "edgeMentionsCapped",
		method: m.method,
		route: m.template,
	});
}

/** Sends the call to Discord: its status, headers to pass back and body, timed per route. */
async function forward(
	p: Proxy,
	m: MatchedRoute,
	url: string,
	headers: Record<string, string | string[]>,
	body: Buffer | undefined,
): Promise<{
	status: number;
	headers: Record<string, string | string[]>;
	body: Buffer;
}> {
	const sentAt = performance.now();
	const up = await request(url, {
		method: m.method as Dispatcher.HttpMethod,
		headers,
		body,
		headersTimeout: MINUTE,
		bodyTimeout: MINUTE,
		dispatcher: upstreamAgent,
	});
	metrics.restDuration.observe(
		{ method: m.method, route: m.template },
		(performance.now() - sentAt) / 1000,
	);
	metrics.restForwarded.inc({
		status: `${Math.floor(up.statusCode / 100)}xx`,
	});
	if (p.opts.debug)
		p.log.info("forwarded", {
			status: up.statusCode,
			method: m.method,
			route: m.template,
		});
	const outHeaders = forwardedHeaders(up.headers);
	delete outHeaders["set-cookie"];
	return {
		status: up.statusCode,
		headers: outHeaders,
		body: Buffer.from(await up.body.arrayBuffer()),
	};
}

/** The request's body (undefined if it has none), or that it is past MAX_BODY. */
async function readBody(
	req: http.IncomingMessage,
): Promise<{ tooLarge: false; body: Buffer | undefined } | { tooLarge: true }> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const c of req) {
		const chunk = c as Buffer;
		size += chunk.length;
		if (size > MAX_BODY) return { tooLarge: true };
		chunks.push(chunk);
	}
	return {
		tooLarge: false,
		body: chunks.length ? Buffer.concat(chunks) : undefined,
	};
}

/** Discord's error code in an error response's JSON body, if it has one. */
function errorCode(body: Buffer): unknown {
	try {
		return (JSON.parse(body.toString("utf8")) as { code?: unknown } | null)
			?.code;
	} catch {
		// not JSON: no error code
		return undefined;
	}
}

/** A 403 with the refusal's class in REFUSED_HEADER (src/edge-protocol/protocol.ts). */
function answerRefused(
	res: http.ServerResponse,
	refusal: RestRefusal,
	reason: string,
): void {
	answerEdgeError(res, 403, `refused (${reason})`, {
		[REFUSED_HEADER]: refusal,
	});
}

/**
 * An answer from the edge itself, not Discord: a Discord-shaped JSON error (code 0) whose
 * message says it is the edge's.
 */
function answerEdgeError(
	res: http.ServerResponse,
	status: number,
	message: string,
	headers: Record<string, string> = {},
): void {
	const body = JSON.stringify({
		message: `interpunct-edge: ${message}`,
		code: 0,
	});
	res.writeHead(status, {
		"content-type": "application/json",
		"content-length": Buffer.byteLength(body),
		...headers,
	});
	res.end(body);
}

/** A path with ids and tokens out of it, for the log: long or numeric segments become ":x". */
function pathForLog(path: string): string {
	return path
		.split("/")
		.map((seg) => (/^\d+$/.test(seg) || seg.length > 20 ? ":x" : seg))
		.join("/");
}

/** The headers passed on, without DROP_HEADERS (own properties only: names come from the request). */
function forwardedHeaders(
	headers: Record<string, string | string[] | undefined>,
): Record<string, string | string[]> {
	return Object.fromEntries(
		Object.entries(headers).filter(
			(e): e is [string, string | string[]] =>
				e[1] !== undefined && !DROP_HEADERS.has(e[0]),
		),
	);
}
