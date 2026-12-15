// The edge's REST proxy: an HTTP server on a unix socket that forwards the bot's
// Discord REST calls, adding the bot token, if they pass the policy (./policy.ts).
//
// It's transparent otherwise: status, body and the rate-limit headers go back unchanged,
// so the bot's @discordjs/rest keeps doing the rate limiting (one bot service).
//
// Metrics: Discord's response time per route template, refusals per route, and the
// interaction callbacks' outcome for the latency tracker (./interactions.ts).

import http from "http";
import { performance } from "node:perf_hooks";
import { Agent, request, type Dispatcher } from "undici";
import { Policy, normalizePath } from "./policy";
import * as metrics from "./metrics";
import { REFUSED_HEADER, type RestRefusal } from "./protocol";
import type { InteractionTracker } from "./interactions";
import { logger, type Logger } from "../observability/log";
import type { MatchedRoute, RouteKey } from "../lib/discord-routes";
import { testEvent } from "../observability/test-events";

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
 * Replaces the `payload_json` part of a multipart/form-data body, leaving the file
 * parts byte for byte. Returns undefined if the body can't be parsed.
 */
export function rewriteMultipart(
	body: Buffer,
	contentType: string,
	edit: (payload: unknown) => unknown,
): Buffer | undefined {
	const bm = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
	if (!bm) return undefined;
	// one of the two alternatives matched
	const delim = Buffer.from("--" + (bm[1] ?? bm[2])!.trim());
	const parts: { start: number; end: number }[] = [];
	let pos = body.indexOf(delim);
	if (pos !== 0) return undefined;
	for (;;) {
		const after = pos + delim.length;
		if (body.subarray(after, after + 2).toString() === "--") break; // closing delimiter
		const next = body.indexOf(
			Buffer.concat([Buffer.from("\r\n"), delim]),
			after,
		);
		if (next < 0) return undefined;
		parts.push({ start: after + 2, end: next }); // after the CRLF following the delimiter
		pos = next + 2;
	}
	let found = false;
	const out: Buffer[] = [];
	let last = 0;
	for (const p of parts) {
		const headerEnd = body.indexOf("\r\n\r\n", p.start);
		if (headerEnd < 0 || headerEnd > p.end) return undefined;
		const headers = body.subarray(p.start, headerEnd).toString("utf8");
		if (!/content-disposition:[^\r\n]*\bname="payload_json"/i.test(headers))
			continue;
		let payload: unknown;
		try {
			payload = JSON.parse(
				body.subarray(headerEnd + 4, p.end).toString("utf8"),
			);
		} catch {
			return undefined;
		}
		out.push(
			body.subarray(last, headerEnd + 4),
			Buffer.from(JSON.stringify(edit(payload)), "utf8"),
		);
		last = p.end;
		found = true;
	}
	if (!found) {
		// no payload_json: treat as an empty message body
		return body;
	}
	out.push(body.subarray(last));
	return Buffer.concat(out);
}

export function createRestProxy(opts: RestProxyOptions): {
	server: http.Server;
} {
	const log = opts.log ?? logger("edge proxy");
	/** Refuses a request for a route the policy allows, for `reason`. */
	const refuseRoute = (
		res: http.ServerResponse,
		cls: RestRefusal,
		reason: string,
		m: MatchedRoute,
	) => {
		metrics.refused.inc({
			reason: cls,
			method: m.method,
			route: m.template,
		});
		log.warn("refused", { reason, method: m.method, route: m.template });
		testEvent({
			event: "edgeRefused",
			where: "proxy",
			reason,
			method: m.method,
			route: m.template,
		});
		// a refused initial response counts as `refused`, not later as `unanswered`
		if (m.key === CALLBACK_ROUTE)
			// the callback route has an :interaction param
			opts.interactions?.refused(m.params.interaction!);
		answerRefused(res, cls, reason);
	};
	/** Refuses a request for a route the policy doesn't allow; `shown` is its path without ids. */
	const refuseUnmatched = (
		res: http.ServerResponse,
		method: string,
		shown: string,
	) => {
		metrics.refused.inc({
			reason: "route",
			method: "_unmatched",
			route: "_unmatched",
		});
		log.warn("refused", {
			reason: "route not allowed",
			method,
			route: shown,
		});
		testEvent({
			event: "edgeRefused",
			where: "proxy",
			reason: "route not allowed",
			method,
			route: shown,
		});
		answerRefused(res, "route", "route not allowed");
	};

	const server = http.createServer((req, res) => {
		handle(req, res).catch((e: unknown) => {
			log.error("proxying failed", { err: e });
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

	async function handle(
		req: http.IncomingMessage,
		res: http.ServerResponse,
	): Promise<void> {
		const method = (req.method ?? "GET").toUpperCase();
		const rawUrl = req.url ?? "/";
		const qIndex = rawUrl.indexOf("?");
		const query = qIndex >= 0 ? rawUrl.slice(qIndex) : "";
		const path = normalizePath(
			qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl,
		);
		const m =
			path === undefined ? undefined : opts.policy.match(method, path);
		if (!m) {
			req.resume();
			return refuseUnmatched(
				res,
				method,
				path === undefined ? "(bad path)" : pathForLog(path),
			);
		}

		// body
		const chunks: Buffer[] = [];
		let size = 0;
		for await (const c of req) {
			size += (c as Buffer).length;
			if (size > MAX_BODY) {
				return refuseRoute(res, "body", "body too large", m);
			}
			chunks.push(c as Buffer);
		}
		let body: Buffer | undefined = chunks.length
			? Buffer.concat(chunks)
			: undefined;
		const contentType = String(req.headers["content-type"] ?? "");

		if (!opts.policy.countAgainstCap(m))
			return refuseRoute(res, "rate", "rate cap", m);

		const isCallback = m.key === CALLBACK_ROUTE;
		let callbackType: unknown;
		if (m.info.message && body) {
			let refusal: string | undefined;
			const edit = (payload: unknown) => {
				if (isCallback)
					callbackType = (payload as { type?: unknown } | null)?.type;
				const verdict = opts.policy.checkMessage(m, payload);
				if (!verdict.ok) refusal = verdict.reason;
				else if (verdict.pingsDropped) {
					metrics.mentionsCapped.inc();
					log.info("mention cap reached, pings dropped", {
						method: m.method,
						route: m.template,
					});
					testEvent({
						event: "edgeMentionsCapped",
						method: m.method,
						route: m.template,
					});
				}
				return payload;
			};
			if (contentType.includes("application/json")) {
				let payload: unknown;
				try {
					payload = JSON.parse(body.toString("utf8"));
				} catch {
					return refuseRoute(res, "body", "bad json", m);
				}
				body = Buffer.from(JSON.stringify(edit(payload)), "utf8");
			} else if (contentType.includes("multipart/form-data")) {
				const rewritten = rewriteMultipart(body, contentType, edit);
				if (!rewritten) {
					return refuseRoute(res, "body", "bad multipart", m);
				}
				body = rewritten;
			} else {
				return refuseRoute(res, "body", "unexpected content type", m);
			}
			if (refusal) {
				// the mention rules (policy.checkMessage)
				return refuseRoute(res, "mention", refusal, m);
			}
		}

		const headers = forwardedHeaders(req.headers);
		// the bot sends a placeholder token; requests without Authorization (interaction
		// tokens) stay without it
		if (req.headers.authorization && !m.info.noAuth)
			headers.authorization = "Bot " + opts.token;
		if (body) headers["content-length"] = String(body.length);

		// the path as the bot sent it (normalizePath only checked it), under the upstream's /api
		const upstreamUrl =
			opts.upstream +
			rawUrl
				.slice(0, qIndex >= 0 ? qIndex : undefined)
				.replace(/^\/api(?=\/)/, "") +
			query;
		const sentAt = performance.now();
		const up = await request(upstreamUrl, {
			method: m.method as Dispatcher.HttpMethod,
			headers,
			body,
			headersTimeout: 60_000,
			bodyTimeout: 60_000,
			dispatcher: upstreamAgent,
		});
		metrics.restDuration.observe(
			{ method: m.method, route: m.template },
			(performance.now() - sentAt) / 1000,
		);
		metrics.restForwarded.inc({
			status: `${Math.floor(up.statusCode / 100)}xx`,
		});
		if (opts.debug)
			log.info("forwarded", {
				status: up.statusCode,
				method: m.method,
				route: m.template,
			});
		const outHeaders = forwardedHeaders(up.headers);
		delete outHeaders["set-cookie"];
		const respBody = Buffer.from(await up.body.arrayBuffer());
		if (isCallback && opts.interactions) {
			let code: unknown;
			if (up.statusCode >= 400)
				try {
					code = (
						JSON.parse(respBody.toString("utf8")) as {
							code?: unknown;
						} | null
					)?.code;
				} catch {
					// not JSON: no error code
				}
			opts.interactions.responded(m.params.interaction!, {
				callbackType,
				status: up.statusCode,
				code,
			});
		}
		outHeaders["content-length"] = String(respBody.length);
		res.writeHead(up.statusCode, outHeaders);
		res.end(respBody);
	}

	return { server };
}

/** A 403 with the refusal's class in REFUSED_HEADER (./protocol.ts). */
function answerRefused(
	res: http.ServerResponse,
	cls: RestRefusal,
	reason: string,
): void {
	const body = JSON.stringify({
		message: `interpunct-edge: refused (${reason})`,
		code: 0,
	});
	res.writeHead(403, {
		"content-type": "application/json",
		"content-length": Buffer.byteLength(body),
		[REFUSED_HEADER]: cls,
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
