// The edge's REST proxy: an HTTP server on a unix socket that forwards the bot's
// Discord REST calls, adding the bot token, if they pass the policy (./policy.ts).
//
// It's transparent otherwise: status, body and the rate-limit headers go back unchanged,
// so each bot process's @discordjs/rest does its own rate limiting from them.
//
// Metrics: Discord's response time per route template, refusals per route, and the
// interaction callbacks' outcome for the latency tracker (./interactions.ts).

import http from "http";
import { randomBytes } from "node:crypto";
import { MIMEType, type MIMEParams } from "node:util";
import { performance } from "node:perf_hooks";
import { Agent, request, type Dispatcher } from "undici";
import { Policy, normalizePath } from "./policy";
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

/**
 * The parts of a message's multipart body, as @discordjs/rest writes them (undici's
 * FormData): the message as JSON, and its files. Discord also reads a message's fields
 * from plain form fields (`content`, `allowed_mentions`), which would pass the policy
 * unchecked, so any other part is refused.
 */
const PAYLOAD_PART = /^content-disposition: form-data; name="payload_json"$/i;
const FILE_PART =
	/^content-disposition: form-data; name="files\[\d+\]"; filename="[^"]*"$/i;

/**
 * A request's media type, with its parameters; undefined if it doesn't parse or names a
 * parameter twice (which one a server reads isn't ours to guess).
 */
export function mediaType(
	contentType: string,
): { essence: string; params: MIMEParams } | undefined {
	let mime: MIMEType;
	try {
		mime = new MIMEType(contentType);
	} catch {
		return undefined;
	}
	const names = [...contentType.matchAll(/;\s*([^=;\s]+)\s*=/g)].map((m) =>
		m[1]!.toLowerCase(),
	);
	if (new Set(names).size !== names.length) return undefined;
	return { essence: mime.essence, params: mime.params };
}

/** A multipart body's parts, read (readMultipart): the files byte for byte, and its message. */
type Multipart = {
	/** each part's header lines (with the blank line after them) and content */
	parts: { headers: Buffer; content: Buffer; isPayload: boolean }[];
	/** the `payload_json` part's JSON; undefined if there is none (files only) */
	payload: unknown;
};

/**
 * Reads a multipart/form-data body with `boundary`: its file parts and its one
 * `payload_json` part. Undefined if the body can't be parsed, or has a part that is
 * neither (PAYLOAD_PART, FILE_PART), or two payloads.
 */
export function readMultipart(
	body: Buffer,
	boundary: string,
): Multipart | undefined {
	const delim = Buffer.from("--" + boundary);
	const spans: { start: number; end: number }[] = [];
	let pos = body.indexOf(delim);
	if (pos !== 0) return undefined;
	for (;;) {
		const after = pos + delim.length;
		if (body.subarray(after, after + 2).toString() === "--") break; // closing delimiter
		if (body.subarray(after, after + 2).toString() !== "\r\n")
			return undefined;
		const next = body.indexOf(
			Buffer.concat([Buffer.from("\r\n"), delim]),
			after,
		);
		if (next < 0) return undefined;
		spans.push({ start: after + 2, end: next }); // after the CRLF following the delimiter
		pos = next + 2;
	}
	const read: Multipart = { parts: [], payload: undefined };
	for (const p of spans) {
		const headerEnd = body.indexOf("\r\n\r\n", p.start);
		if (headerEnd < 0 || headerEnd > p.end) return undefined;
		const dispositions = body
			.subarray(p.start, headerEnd)
			.toString("utf8")
			.split("\r\n")
			.filter((line) => /^content-disposition:/i.test(line));
		if (dispositions.length !== 1) return undefined;
		// one disposition, checked above
		const disposition = dispositions[0]!;
		const part = {
			headers: body.subarray(p.start, headerEnd + 4),
			content: body.subarray(headerEnd + 4, p.end),
			isPayload: !FILE_PART.test(disposition),
		};
		if (part.isPayload) {
			if (!PAYLOAD_PART.test(disposition)) return undefined;
			if (read.parts.some((x) => x.isPayload)) return undefined;
			try {
				read.payload = JSON.parse(part.content.toString("utf8"));
			} catch {
				return undefined;
			}
		}
		read.parts.push(part);
	}
	return read;
}

/**
 * Writes a read multipart body out again under a boundary of the edge's own, with
 * `payload` as its `payload_json`. What the edge checked is then all Discord can read,
 * whatever else the bot's Content-Type or body said (another boundary, a preamble or an
 * epilogue). Undefined if the boundary happens to be in the content.
 */
export function writeMultipart(
	read: Multipart,
	payload: unknown,
	boundary = "interpunct-edge-" + randomBytes(16).toString("hex"),
): { body: Buffer; contentType: string } | undefined {
	const delim = Buffer.from("--" + boundary);
	const out: Buffer[] = [];
	for (const part of read.parts) {
		const content = part.isPayload
			? Buffer.from(JSON.stringify(payload), "utf8")
			: part.content;
		if (part.headers.includes(delim) || content.includes(delim))
			return undefined;
		out.push(delim, Buffer.from("\r\n"), part.headers, content);
		out.push(Buffer.from("\r\n"));
	}
	out.push(delim, Buffer.from("--\r\n"));
	return {
		body: Buffer.concat(out),
		contentType: `multipart/form-data; boundary=${boundary}`,
	};
}

/** What the proxy's steps share: its options and its logger. */
type Proxy = { opts: RestProxyOptions; log: Logger };

export function createRestProxy(opts: RestProxyOptions): {
	server: http.Server;
} {
	const p: Proxy = { opts, log: opts.log ?? logger("edge proxy") };
	const server = http.createServer((req, res) => {
		handle(p, req, res).catch((e: unknown) => {
			p.log.error("proxying failed", { err: e });
			if (!res.headersSent) {
				const body = JSON.stringify({
					message: "interpunct-edge: upstream error",
					code: 0,
				});
				res.writeHead(502, { "content-type": "application/json" });
				res.end(body);
			} else res.destroy();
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

/** A request's path (with its /api prefix and version) and its query string, split. */
function splitUrl(rawUrl: string): { rawPath: string; query: string } {
	const qIndex = rawUrl.indexOf("?");
	return qIndex >= 0
		? { rawPath: rawUrl.slice(0, qIndex), query: rawUrl.slice(qIndex) }
		: { rawPath: rawUrl, query: "" };
}

/** A query string of RFC 3986's query characters only: no "#" or anything a client rewrites. */
const QUERY_CHARS =
	/^(?:\?(?:[A-Za-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9A-Fa-f]{2})*)?$/;

/**
 * The URL a checked request goes to: the upstream, the API version the bot asked for, the
 * path the policy checked and the query. Undefined if a URL parser would read another
 * path from it (then Discord could see another route than the one checked).
 */
function upstreamUrl(
	upstream: string,
	rawPath: string,
	path: string,
	query: string,
): string | undefined {
	if (!QUERY_CHARS.test(query)) return undefined;
	const version = /^(?:\/api)?(\/v\d+)(?=\/)/.exec(rawPath)?.[1] ?? "";
	const url = upstream + version + path + query;
	return new URL(url).pathname === new URL(upstream).pathname + version + path
		? url
		: undefined;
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
	const body = JSON.stringify({
		message: `interpunct-edge: refused (${reason})`,
		code: 0,
	});
	res.writeHead(403, {
		"content-type": "application/json",
		"content-length": Buffer.byteLength(body),
		[REFUSED_HEADER]: refusal,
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
