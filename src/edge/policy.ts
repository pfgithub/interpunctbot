import { env } from "../env";
import {
	compileRoutes,
	DISCORD_ROUTES,
	matchRoute,
	splitRouteKey,
	type RouteInfo,
	type RouteKey,
} from "../lib/discord-routes";
// The edge's REST policy: what the bot process may ask Discord to do with the token.
//
// The bot (all the command and parsing code) never holds the token; it sends its REST
// calls to the edge (src/edge/rest-proxy.ts), which adds the token, but only for calls
// that pass this policy. A compromised bot can then only do what the features do:
//   - routes: only those in the route table (src/lib/discord-routes.ts). Anything else (PATCH /users/@me, DELETE
//     /guilds/:id, role edits, webhook creation, application edits, …) is refused.
//   - mentions: a message without `allowed_mentions` gets `{ parse: [] }` (pings off unless
//     the call says whom, src/lib/mentions.ts). `parse: ["roles"]` is refused (no feature
//     uses it). `@everyone`/`@here` and explicit role pings are allowed when the bot asks
//     for them (pinbottom, welcome messages, the ticket staff ping), but at most
//     `mentionCap` such messages per channel per hour; past that, they are sent without
//     the ping.
//   - rate caps: bursts that no feature produces (mass bans, channel creates and deletes, DMs)
//     are refused.
// Nothing in here logs message content: refusals are logged by route template and reason.
//
// This file and the route table must stay small and dependency-free: they run in the process
// that has the token.

const MIN = 60_000;

/** An allowed route: its method and template, and what the policy does with it. */
export type Route = RouteInfo & {
	method: string;
	/** e.g. "/channels/:channel/messages/:message"; ":x" matches one path segment */
	template: string;
};

/**
 * The routes the bot processes may call: the route table (src/lib/discord-routes.ts) without
 * the edge's own calls, and without the picture tests' route unless they are on. A route
 * that's missing fails at runtime with "interpunct-edge: route not allowed"; the bot's REST
 * client (src/transport/discord-rest.ts) only takes routes from the table.
 */
const ALLOWED: RouteKey[] = (Object.keys(DISCORD_ROUTES) as RouteKey[]).filter(
	(key) => {
		const info: RouteInfo = DISCORD_ROUTES[key];
		return !info.edge && (!info.testing || env.pictureTests);
	},
);

export const ROUTES: Route[] = ALLOWED.map((key) => ({
	...DISCORD_ROUTES[key],
	...splitRouteKey(key),
}));

export type MatchedRoute = { route: Route; params: Record<string, string> };

/**
 * The path without the API prefix and version ("/api/v10/channels/1/messages" →
 * "/channels/1/messages"), with "@" unescaped, or undefined for a malformed path.
 */
export function normalizePath(rawPath: string): string | undefined {
	// split always returns at least one part
	const p = rawPath
		.split("?")[0]!
		.replace(/^\/api(?=\/)/, "")
		.replace(/^\/v\d+(?=\/)/, "")
		.replace(/%40/gi, "@");
	if (!p.startsWith("/")) return undefined;
	// every segment must decode to something without "/" and must not be "." or "..":
	// the route Discord sees has to be the route checked here
	for (const seg of p.split("/").slice(1)) {
		let decoded: string;
		try {
			decoded = decodeURIComponent(seg);
		} catch {
			return undefined;
		}
		if (
			decoded === "" ||
			decoded === "." ||
			decoded === ".." ||
			decoded.includes("/") ||
			decoded.includes("\\")
		)
			return undefined;
	}
	return p;
}

export class Policy {
	private routes = compileRoutes(ALLOWED);
	private hits = new Map<string, number[]>();
	/** pinging messages per channel per hour before pings are dropped */
	mentionCap: number;

	constructor(opts: { mentionCap?: number } = {}) {
		this.mentionCap = opts.mentionCap ?? 60;
	}

	match(method: string, path: string): MatchedRoute | undefined {
		const m = matchRoute(method, path, this.routes);
		return (
			m && {
				route: { ...m.info, method: m.method, template: m.template },
				params: m.params,
			}
		);
	}

	/** Sliding-window counter; true if this hit is within `limit` per `windowMs`. */
	private take(
		key: string,
		limit: number,
		windowMs: number,
		now: number,
	): boolean {
		const list = (this.hits.get(key) ?? []).filter(
			(t) => now - t < windowMs,
		);
		if (list.length >= limit) {
			this.hits.set(key, list);
			return false;
		}
		list.push(now);
		this.hits.set(key, list);
		return true;
	}

	/** Forget old counters (call every few minutes). */
	sweep(now = Date.now()): void {
		for (const [k, list] of this.hits) {
			const fresh = list.filter((t) => now - t < 60 * MIN);
			if (fresh.length) this.hits.set(k, fresh);
			else this.hits.delete(k);
		}
	}

	/** Rate cap of the route; a reason string if refused. */
	checkCap(m: MatchedRoute, now = Date.now()): string | undefined {
		const cap = m.route.cap;
		if (!cap) return undefined;
		// eslint-disable-next-line local/no-proto-key-lookup -- cap.per is a parameter name from the route table
		const key = `cap ${m.route.method} ${m.route.template} ${cap.per ? m.params[cap.per] : ""}`;
		return this.take(key, cap.limit, cap.windowMs, now)
			? undefined
			: "rate cap";
	}

	/**
	 * Applies the mention rules to a message body (in place). Returns a reason string if
	 * the message must be refused, and whether pings were dropped because of the cap.
	 */
	checkMessage(
		m: MatchedRoute,
		body: unknown,
		now = Date.now(),
	): { refuse?: string; changed: boolean; capped?: boolean } {
		let msg: unknown = body;
		if (m.route.message === "interaction") {
			// only CHANNEL_MESSAGE_WITH_SOURCE (4) and UPDATE_MESSAGE (7) carry a message
			if (
				!isObject(body) ||
				(body.type !== 4 && body.type !== 7) ||
				!isObject(body.data)
			)
				return { changed: false };
			msg = body.data;
		}
		if (!isObject(msg)) return { changed: false };
		const am = msg.allowed_mentions;
		if (am == null) {
			msg.allowed_mentions = { parse: [] };
			return { changed: true };
		}
		if (!isObject(am))
			return {
				refuse: "allowed_mentions is not an object",
				changed: false,
			};
		const parse = am.parse ?? [];
		if (
			!Array.isArray(parse) ||
			!parse.every(
				(p) => p === "everyone" || p === "users" || p === "roles",
			)
		) {
			return { refuse: "bad allowed_mentions.parse", changed: false };
		}
		if (parse.includes("roles"))
			return { refuse: "allowed_mentions.parse roles", changed: false };
		const roles = am.roles ?? [];
		if (!Array.isArray(roles))
			return { refuse: "bad allowed_mentions.roles", changed: false };

		const content = typeof msg.content === "string" ? msg.content : "";
		const pingsEveryone =
			parse.includes("everyone") && /@(everyone|here)/.test(content);
		const pingsRole = roles.some(
			(r) => typeof r === "string" && content.includes(`<@&${r}>`),
		);
		if (!pingsEveryone && !pingsRole) return { changed: false };
		const key = m.params.channel ?? m.params.token ?? "";
		if (this.take("mention " + key, this.mentionCap, 60 * MIN, now))
			return { changed: false };
		// over the cap: send it, without the ping
		am.parse = parse.filter((p) => p !== "everyone");
		am.roles = [];
		return { changed: true, capped: true };
	}
}

function isObject(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v != null && !Array.isArray(v);
}
