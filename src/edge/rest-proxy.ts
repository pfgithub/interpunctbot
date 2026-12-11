// The edge's REST proxy: an HTTP server on a unix socket that forwards the bot's
// Discord REST calls, adding the bot token, if they pass the policy (./policy.ts).
//
// It's transparent otherwise: status, body and the rate-limit headers go back unchanged,
// so the bot's @discordjs/rest keeps doing the rate limiting (one bot service).
//
// Metrics: Discord's response time per route template, refusals per route, and the
// interaction callbacks' outcome for the latency tracker (./interactions.ts).

const CALLBACK_ROUTE = "/interactions/:interaction/:token/callback";

import http from "http";
import { performance } from "node:perf_hooks";
import { Agent, request } from "undici";
import { Policy, normalizePath, type MatchedRoute } from "./policy";
import * as metrics from "./metrics";
import type { InteractionTracker } from "./interactions";
import { log as logger } from "../log";

/**
 * Connections to Discord: HTTP/1.1, as the rest of the bot's REST stack (@discordjs/rest)
 * speaks it; undici would otherwise negotiate HTTP/2 with discord.com.
 */
const upstreamAgent = new Agent({ allowH2: false });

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

export type RestProxyStats = {
	/** refused requests by reason and route template (never message content) */
	refused: Map<string, number>;
	/** messages whose pings were dropped because of the mention cap */
	mentionsCapped: number;
	forwarded: number;
};

export type RestProxyOptions = {
	/** e.g. https://discord.com/api (no trailing slash, no version) */
	upstream: string;
	token: string;
	policy: Policy;
	log?: (line: string) => void;
	/** Shared with the gateway relay, which sees the interactions arrive. */
	interactions?: InteractionTracker;
};

/** The metric class of a refusal (the bot counts them: x-interpunct-edge-refused, src/metrics.ts). */
function refusalClass(reason: string): "route" | "mention" | "rate" | "body" {
	if (reason === "route not allowed") return "route";
	if (reason === "rate cap") return "rate";
	if (reason.includes("allowed_mentions")) return "mention";
	return "body";
}

function refuse(res: http.ServerResponse, reason: string): void {
	const body = JSON.stringify({
		message: `interpunct-edge: refused (${reason})`,
		code: 0,
	});
	res.writeHead(403, {
		"content-type": "application/json",
		"content-length": Buffer.byteLength(body),
		"x-interpunct-edge-refused": refusalClass(reason),
	});
	res.end(body);
}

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
	stats: RestProxyStats;
} {
	const stats: RestProxyStats = {
		refused: new Map(),
		mentionsCapped: 0,
		forwarded: 0,
	};
	const log = opts.log ?? ((line) => logger.info(line));
	const count = (
		reason: string,
		m: MatchedRoute | string,
		method: string,
	) => {
		const key = `${reason}: ${method} ${typeof m === "string" ? m : m.route.template}`;
		stats.refused.set(key, (stats.refused.get(key) ?? 0) + 1);
		metrics.refused.inc({ reason: refusalClass(reason) });
		metrics.refusedRoutes.inc({
			reason: refusalClass(reason),
			method: typeof m === "string" ? "_unmatched" : method,
			route: typeof m === "string" ? "_unmatched" : m.route.template,
		});
		log("edge: refused " + key);
		// a refused initial response counts as `refused`, not later as `unanswered`
		if (typeof m !== "string" && m.route.template === CALLBACK_ROUTE)
			// the callback route has an :interaction param
			opts.interactions?.refused(m.params.interaction!);
	};

	const server = http.createServer((req, res) => {
		handle(req, res).catch((e: unknown) => {
			log("edge: proxy error " + String(e && (e as Error).message));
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
		if (!m || path === undefined) {
			// ids and tokens out of the log: long or numeric segments become ":x"
			const shown =
				path === undefined
					? "(bad path)"
					: path
							.split("/")
							.map((seg) =>
								/^\d+$/.test(seg) || seg.length > 20
									? ":x"
									: seg,
							)
							.join("/");
			count("route not allowed", shown, method);
			req.resume();
			return refuse(res, "route not allowed");
		}

		// body
		const chunks: Buffer[] = [];
		let size = 0;
		for await (const c of req) {
			size += (c as Buffer).length;
			if (size > MAX_BODY) {
				count("body too large", m, method);
				return refuse(res, "body too large");
			}
			chunks.push(c as Buffer);
		}
		let body: Buffer | undefined = chunks.length
			? Buffer.concat(chunks)
			: undefined;
		const contentType = String(req.headers["content-type"] ?? "");

		const capReason = opts.policy.checkCap(m);
		if (capReason) {
			count(capReason, m, method);
			return refuse(res, capReason);
		}

		const isCallback = m.route.template === CALLBACK_ROUTE;
		let callbackType: unknown;
		if (m.route.message && body) {
			let refusal: string | undefined;
			const edit = (payload: unknown) => {
				if (isCallback)
					callbackType = (payload as { type?: unknown } | null)?.type;
				const r = opts.policy.checkMessage(m, payload);
				if (r.refuse) refusal = r.refuse;
				if (r.capped) {
					stats.mentionsCapped++;
					metrics.mentionsCapped.inc();
					log(
						`edge: mention cap reached, pings dropped: ${method} ${m.route.template}`,
					);
				}
				return payload;
			};
			if (contentType.includes("application/json")) {
				let payload: unknown;
				try {
					payload = JSON.parse(body.toString("utf8"));
				} catch {
					count("bad json", m, method);
					return refuse(res, "bad json");
				}
				body = Buffer.from(JSON.stringify(edit(payload)), "utf8");
			} else if (contentType.includes("multipart/form-data")) {
				const rewritten = rewriteMultipart(body, contentType, edit);
				if (!rewritten) {
					count("bad multipart", m, method);
					return refuse(res, "bad multipart");
				}
				body = rewritten;
			} else {
				count("unexpected content type", m, method);
				return refuse(res, "unexpected content type");
			}
			if (refusal) {
				count(refusal, m, method);
				return refuse(res, refusal);
			}
		}

		const headers: Record<string, string | string[]> = {};
		for (const [k, v] of Object.entries(req.headers)) {
			if (v === undefined || DROP_HEADERS.has(k)) continue;
			headers[k] = v;
		}
		// the bot sends a placeholder token; requests without Authorization (interaction
		// tokens) stay without it
		if (req.headers.authorization && !m.route.noAuth)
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
			method: method as "GET",
			headers,
			body,
			headersTimeout: 60_000,
			bodyTimeout: 60_000,
			dispatcher: upstreamAgent,
		});
		metrics.restDuration.observe(
			{ method, route: m.route.template },
			(performance.now() - sentAt) / 1000,
		);
		stats.forwarded++;
		metrics.restForwarded.inc({
			status: `${Math.floor(up.statusCode / 100)}xx`,
		});
		if (process.env.INTERPUNCT_EDGE_DEBUG)
			log(`edge: ${up.statusCode} ${method} ${m.route.template}`);
		const outHeaders: Record<string, string | string[]> = {};
		for (const [k, v] of Object.entries(up.headers)) {
			if (v === undefined || DROP_HEADERS.has(k) || k === "set-cookie")
				continue;
			outHeaders[k] = v;
		}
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
			opts.interactions.responded(
				m.params.interaction!,
				callbackType,
				up.statusCode,
				code,
			);
		}
		outHeaders["content-length"] = String(respBody.length);
		res.writeHead(up.statusCode, outHeaders);
		res.end(respBody);
	}

	return { server, stats };
}
