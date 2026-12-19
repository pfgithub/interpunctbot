// REST over HTTP: the route table the fake answers (filled by routes.ts), and each request's
// way through it: read the body, record the call, check the token, find the route, wait out
// the latency a test set, refuse or answer it, hold the answer. Third-party URLs the bot
// fetches arrive here too (no-network.cjs) and are answered from `external`.

import type http from "node:http";
import {
	InteractionResponseType,
	RESTJSONErrorCodes,
} from "discord-api-types/v10";
import type { FakeDiscord } from "../fake-discord.ts";
import { recordSent } from "./record.ts";
import {
	DiscordError,
	MESSAGE_ROUTES,
	effectivePings,
	type FakeRoute,
	type RecordedCall,
	type RouteHandler,
	type RouteParams,
	type RouteResult,
	type SentJson,
} from "./protocol.ts";
import { textOf } from "./text.ts";

type Route = {
	key: FakeRoute;
	method: string;
	regex: RegExp;
	keys: string[];
	handler: RouteHandler;
};

/** A link to a file posted in Discord, as the bot fetches it (no scheme). */
const POSTED_FILE =
	/^(cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\//;
/** What a posted file's link answers: the fake keeps no files' bytes. */
const POSTED_FILE_STUB: FakeDiscord["external"] extends Map<string, infer V>
	? V
	: never = {
	status: 200,
	body: "a posted file",
	contentType: "application/octet-stream",
};
export class Rest {
	private readonly routes: Route[] = [];
	/** REST requests received and not yet answered: each its call, once it is read. */
	private readonly open = new Set<{ call?: RecordedCall }>();
	/** REST requests received and not yet answered. */
	get inflight(): number {
		return this.open.size;
	}
	/** Whether a request not yet answered is one `counts` takes (one not read yet always is). */
	busy(counts: (call: RecordedCall) => boolean = () => true): boolean {
		for (const { call } of this.open)
			if (!call || counts(call)) return true;
		return false;
	}

	constructor(private readonly fake: FakeDiscord) {}

	/** The route keys answered, in the order they're matched. */
	answeredRoutes(): FakeRoute[] {
		return this.routes.map((r) => r.key);
	}

	addRoute<T extends FakeRoute>(
		key: T,
		handler: RouteHandler<RouteParams<T>>,
	): void {
		const i = key.indexOf(" ");
		const method = key.slice(0, i);
		const template = key.slice(i + 1);
		const keys: string[] = [];
		const regex = new RegExp(
			"^" +
				template.replace(/:(\w+)/g, (_, k) => {
					keys.push(k);
					return "([^/]+)";
				}) +
				"$",
		);
		// the regex captures exactly the template's keys, so params has them all
		this.routes.push({
			key,
			method,
			regex,
			keys,
			handler: handler as RouteHandler,
		});
	}

	async onHttp(
		req: http.IncomingMessage,
		res: http.ServerResponse,
	): Promise<void> {
		const request: { call?: RecordedCall } = {};
		this.open.add(request);
		try {
			await this.handleHttp(req, res, request);
		} finally {
			this.open.delete(request);
		}
	}

	private async handleHttp(
		req: http.IncomingMessage,
		res: http.ServerResponse,
		request: { call?: RecordedCall },
	): Promise<void> {
		const fake = this.fake;
		const url = new URL(req.url ?? "/", fake.baseUrl);
		const { raw, body } = await readBody(req);
		if (url.pathname.startsWith("/__external/")) {
			this.answerExternal(req, url, raw, res);
			return;
		}
		// @discordjs/rest 2 sends "@original"/"@me" percent-encoded; Discord accepts both
		const path = url.pathname
			.replace(/^\/api(\/v\d+)?/, "")
			.replace(/%40/gi, "@");
		const query = Object.fromEntries(url.searchParams);
		const method = req.method ?? "GET";
		const call = recordCall(req, method, path, query, body);
		request.call = call;

		let result: RouteResult;
		const auth = req.headers.authorization;
		const isInteractionRoute =
			path.startsWith("/interactions/") || path.startsWith("/webhooks/");
		const match = this.routes.find(
			(r) => r.method === method && r.regex.test(path),
		);
		if (!isInteractionRoute && auth !== `Bot ${fake.token}`) {
			result = {
				status: 401,
				body: { message: "401: Unauthorized", code: 0 },
			};
		} else if (!match) {
			result = {
				status: 501,
				body: {
					message: `fake-discord: unhandled route ${method} ${path}`,
					code: 0,
				},
			};
			fake.unhandled.push(call);
		} else {
			result = await this.runRoute(match, path, call);
		}

		call.status = result.status;
		call.index = fake.calls.length;
		fake.calls.push(call);
		fake.emit("call", call);
		// the string review's recording: the id of the trees of its texts
		// (src/transport/text-trees.ts)
		const treesId = req.headers["x-interpunct-text-trees"];
		recordSent(
			fake,
			call,
			body,
			result.body,
			typeof treesId === "string" ? treesId : undefined,
		);
		// a request no route matched has no slow or held answer
		if (match) {
			const answerDelay = fake.slowResponses.get(match.key);
			if (answerDelay)
				await new Promise((r) => setTimeout(r, answerDelay));
			await fake.heldResponses.wait(match.key);
		}
		const json =
			result.body === undefined ? "" : JSON.stringify(result.body);
		res.writeHead(result.status, {
			...(json ? { "content-type": "application/json" } : {}),
		});
		res.end(json);
	}

	/**
	 * Stubbed third-party HTTP (see no-network.cjs): answers from `external`, then files
	 * posted in Discord (its CDN's attachment links), else 404.
	 */
	private answerExternal(
		req: http.IncomingMessage,
		url: URL,
		raw: string,
		res: http.ServerResponse,
	): void {
		const fake = this.fake;
		const key = url.pathname.slice("/__external/".length) + url.search;
		fake.externalCalls.push({
			method: req.method ?? "GET",
			url: "https://" + key,
			body: raw,
		});
		// exact key, else the longest "prefix*" key that matches, else a file posted in
		// Discord (its bytes aren't kept: a stand-in)
		const stub =
			fake.external.get(key) ??
			[...fake.external.entries()]
				.filter(
					([k]) => k.endsWith("*") && key.startsWith(k.slice(0, -1)),
				)
				.sort(([a], [b]) => b.length - a.length)[0]?.[1] ??
			(POSTED_FILE.test(key) ? POSTED_FILE_STUB : undefined);
		if (!stub)
			fake.unhandled.push({
				method: req.method ?? "GET",
				path: "https://" + key,
				route: `EXTERNAL ${key}`,
				params: {},
				query: {},
				body: raw,
				status: 404,
				at: Date.now(),
				index: -1,
			});
		if (stub?.unreachable) {
			req.socket.destroy();
			return;
		}
		res.writeHead(stub ? (stub.status ?? 200) : 404, {
			"content-type": stub?.contentType ?? "text/plain",
			...stub?.headers,
		});
		res.end(stub?.body ?? "fake-discord: no stub for https://" + key);
	}

	/**
	 * Runs a matched route for an authorized call: fills its params, waits out any test
	 * latency, applies a refusal the test asked for, checks pings, and turns a
	 * DiscordError into Discord's error answer (any other throw is a 500 and unhandled).
	 */
	private async runRoute(
		match: Route,
		path: string,
		call: RecordedCall,
	): Promise<RouteResult> {
		const fake = this.fake;
		const body = call.body;
		const m = match.regex.exec(path)!;
		match.keys.forEach(
			(k, i) => (call.params[k] = decodeURIComponent(m[i + 1]!)),
		);
		const route = match.key;
		call.route = route;
		const delay =
			(fake.slowRoutes.get(route) ?? 0) + fake.latency.rest(route);
		if (delay) await new Promise((r) => setTimeout(r, delay));
		try {
			const refuse = fake.refuseRoutes.get(route) ?? 0;
			if (refuse > 0) {
				fake.refuseRoutes.set(route, refuse - 1);
				throw new DiscordError(
					400,
					RESTJSONErrorCodes.InvalidFormBodyOrContentType,
					"Invalid Form Body: refused by the test",
				);
			}
			if (MESSAGE_ROUTES.has(route))
				this.checkPings(route, messageOf(route, body));
			return await match.handler({
				params: call.params,
				query: call.query,
				body,
			});
		} catch (e) {
			if (e instanceof DiscordError)
				return {
					status: e.status,
					body: { message: e.message, code: e.code },
				};
			fake.unhandled.push(call);
			return {
				status: 500,
				body: {
					message: "fake-discord: handler crashed: " + String(e),
					code: 0,
				},
			};
		}
	}

	/** Record a message-creating/editing REST body that would ping @everyone/@here or a role. */
	private checkPings(route: FakeRoute, body: SentJson): void {
		const mentions = effectivePings(body);
		if (mentions.length)
			this.fake.pings.push({
				route,
				mentions,
				content: textOf(body),
				allowed_mentions: body.allowed_mentions,
			});
	}
}

/** interaction callbacks that carry a message in `data` */
const MESSAGE_CALLBACKS: readonly unknown[] = [
	InteractionResponseType.ChannelMessageWithSource,
	InteractionResponseType.UpdateMessage,
];

/** The message a message route's body sends: an interaction callback's `data`, if any. */
function messageOf(route: FakeRoute, body: SentJson): SentJson {
	// a forum post's first message
	if (route === "POST /channels/:channel/threads") return body?.message;
	if (!route.endsWith("/callback")) return body;
	return MESSAGE_CALLBACKS.includes(body?.type) ? body.data : undefined;
}

/**
 * A request's body: JSON parsed; a multipart upload as its payload_json with the files
 * kept as text in `_files`; anything else as `{ _raw, _contentType }`.
 */
async function readBody(
	req: http.IncomingMessage,
): Promise<{ raw: string; body: SentJson }> {
	const chunks: Buffer[] = [];
	for await (const c of req) chunks.push(c as Buffer);
	const rawBuf = Buffer.concat(chunks);
	const raw = rawBuf.toString("utf8");
	if (!raw) return { raw, body: undefined };
	const ct = req.headers["content-type"] ?? "";
	if (ct.includes("application/json")) return { raw, body: JSON.parse(raw) };
	if (!ct.includes("multipart/form-data"))
		return { raw, body: { _raw: raw, _contentType: ct } };
	// file uploads: payload_json + files[n]
	const form = await new Response(rawBuf, {
		headers: { "content-type": ct },
		// eslint-disable-next-line @typescript-eslint/no-deprecated -- enough for the fake's uploads
	}).formData();
	const payload = form.get("payload_json");
	const body: SentJson = JSON.parse(
		typeof payload === "string" ? payload : "{}",
	);
	body._files = [];
	for (const [field, value] of form.entries()) {
		if (field === "payload_json" || typeof value === "string") continue;
		body._files.push({
			field,
			filename: value.name,
			content: await value.text(),
		});
	}
	return { raw, body };
}

/** A call as recorded before routing: unrouted, with no status yet. */
function recordCall(
	req: http.IncomingMessage,
	method: string,
	path: string,
	query: Record<string, string>,
	body: SentJson,
): RecordedCall {
	const reason = req.headers["x-audit-log-reason"];
	return {
		method,
		path,
		route: `UNROUTED ${method} ${path}`,
		params: {},
		query,
		body,
		status: 0,
		at: Date.now(),
		index: -1,
		authorization: req.headers.authorization,
		auditLogReason:
			reason === undefined
				? undefined
				: decodeURIComponent(String(reason)),
	};
}
