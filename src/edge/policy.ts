// The edge's REST policy: what the bot process may ask Discord to do with the token.
//
// The bot (all the command and parsing code) never holds the token; it sends its REST
// calls to the edge (src/edge/rest-proxy.ts), which adds the token, but only for calls
// that pass this policy. A compromised bot can then only do what the features do:
//   - routes: only those in ROUTES below. Anything else (PATCH /users/@me, DELETE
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
// This file must stay small and dependency-free: it runs in the process that has the token.

export type Route = {
	method: string;
	/** e.g. "/channels/:channel/messages/:message"; ":x" matches one path segment */
	template: string;
	/** the message body is checked for mentions (see checkMessage) */
	message?: "body" | "interaction";
	/** rate cap: at most `limit` calls per `windowMs`, per value of the `per` param (or globally) */
	cap?: { per?: string; limit: number; windowMs: number };
	/** sent without the bot's Authorization header (interaction tokens) */
	noAuth?: boolean;
};

const MIN = 60_000;

/**
 * Every Discord REST route the bot uses. Keep in sync with the code: a route that's
 * missing here fails at runtime with "interpunct-edge: route not allowed" (and fails the
 * scenario tests that run through the edge).
 */
export const ROUTES: Route[] = [
	// startup (the shard count and gateway come from the edge's hello, not GET /gateway/bot)
	{ method: "GET", template: "/users/@me" },
	{ method: "GET", template: "/oauth2/applications/@me" },
	{ method: "GET", template: "/applications/@me" },
	// slash command sync (global, and the development guild)
	{ method: "GET", template: "/applications/:app/commands" },
	{ method: "POST", template: "/applications/:app/commands" },
	{ method: "PATCH", template: "/applications/:app/commands/:command" },
	{ method: "DELETE", template: "/applications/:app/commands/:command" },
	{ method: "GET", template: "/applications/:app/guilds/:guild/commands" },
	{ method: "POST", template: "/applications/:app/guilds/:guild/commands" },
	{
		method: "PATCH",
		template: "/applications/:app/guilds/:guild/commands/:command",
	},
	{
		method: "DELETE",
		template: "/applications/:app/guilds/:guild/commands/:command",
	},
	// the bot's own emojis (src/bot/app-emojis.ts): read them, upload new ones, remove old ones
	{ method: "GET", template: "/applications/:app/emojis" },
	{
		method: "POST",
		template: "/applications/:app/emojis",
		cap: { limit: 1000, windowMs: 60 * MIN },
	},
	{
		method: "DELETE",
		template: "/applications/:app/emojis/:emoji",
		cap: { limit: 1000, windowMs: 60 * MIN },
	},

	// messages
	{ method: "GET", template: "/channels/:channel/messages" },
	{
		method: "POST",
		template: "/channels/:channel/messages",
		message: "body",
	},
	{ method: "GET", template: "/channels/:channel/messages/:message" },
	{
		method: "PATCH",
		template: "/channels/:channel/messages/:message",
		message: "body",
	},
	{ method: "DELETE", template: "/channels/:channel/messages/:message" },
	{ method: "POST", template: "/channels/:channel/messages/bulk-delete" },
	{
		method: "POST",
		template: "/channels/:channel/messages/:message/crosspost",
	},
	{ method: "POST", template: "/channels/:channel/typing" },
	{ method: "GET", template: "/channels/:channel/pins" },
	{ method: "PUT", template: "/channels/:channel/pins/:message" },
	{ method: "DELETE", template: "/channels/:channel/pins/:message" },
	{ method: "GET", template: "/channels/:channel/messages/pins" },
	{ method: "PUT", template: "/channels/:channel/messages/pins/:message" },
	{ method: "DELETE", template: "/channels/:channel/messages/pins/:message" },
	// reactions
	{
		method: "GET",
		template: "/channels/:channel/messages/:message/reactions/:emoji",
	},
	{
		method: "PUT",
		template: "/channels/:channel/messages/:message/reactions/:emoji/@me",
	},
	{
		method: "DELETE",
		template: "/channels/:channel/messages/:message/reactions/:emoji/@me",
	},
	{
		method: "DELETE",
		template: "/channels/:channel/messages/:message/reactions/:emoji/:user",
	},
	{
		method: "DELETE",
		template: "/channels/:channel/messages/:message/reactions/:emoji",
	},

	// channels (tickets, channel commands)
	{ method: "GET", template: "/channels/:channel" },
	{ method: "PATCH", template: "/channels/:channel" },
	{
		method: "DELETE",
		template: "/channels/:channel",
		cap: { limit: 60, windowMs: MIN },
	},
	{ method: "PUT", template: "/channels/:channel/permissions/:overwrite" },
	{ method: "DELETE", template: "/channels/:channel/permissions/:overwrite" },
	{
		method: "POST",
		template: "/guilds/:guild/channels",
		cap: { per: "guild", limit: 30, windowMs: MIN },
	},

	// guilds, members, roles
	{ method: "GET", template: "/guilds/:guild" },
	{ method: "GET", template: "/guilds/:guild/members/:user" },
	{ method: "GET", template: "/guilds/:guild/roles/member-counts" },
	{ method: "PUT", template: "/guilds/:guild/members/:user/roles/:role" },
	{ method: "DELETE", template: "/guilds/:guild/members/:user/roles/:role" },
	{
		method: "PUT",
		template: "/guilds/:guild/bans/:user",
		cap: { per: "guild", limit: 30, windowMs: MIN },
	},
	{ method: "GET", template: "/guilds/:guild/emojis/:emoji" },
	{ method: "PATCH", template: "/guilds/:guild/emojis/:emoji" },

	// users, DMs
	{ method: "GET", template: "/users/:user" },
	{
		method: "POST",
		template: "/users/@me/channels",
		cap: { limit: 120, windowMs: MIN },
	},

	// interactions: authorized by the interaction token, not the bot token
	{
		method: "POST",
		template: "/interactions/:interaction/:token/callback",
		message: "interaction",
		noAuth: true,
	},
	{
		method: "GET",
		template: "/webhooks/:app/:token/messages/:message",
		noAuth: true,
	},
	{
		method: "PATCH",
		template: "/webhooks/:app/:token/messages/:message",
		message: "body",
		noAuth: true,
	},
	{
		method: "DELETE",
		template: "/webhooks/:app/:token/messages/:message",
		noAuth: true,
	},
	{
		method: "POST",
		template: "/webhooks/:app/:token",
		message: "body",
		noAuth: true,
	},

	// the picture tests of a testing bot (src/bot/features/pictest), never in production
	...(process.env.INTERPUNCT_PICTURE_TESTS === "1"
		? [{ method: "POST", template: "/attachments/refresh-urls" } as Route]
		: []),
];

type CompiledRoute = Route & { regex: RegExp; keys: string[] };

function compile(routes: Route[]): CompiledRoute[] {
	return routes.map((r) => {
		const keys: string[] = [];
		const regex = new RegExp(
			"^" +
				r.template
					.split("/")
					.map((seg) => {
						if (seg.startsWith(":")) {
							keys.push(seg.slice(1));
							return "([^/]+)";
						}
						return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
					})
					.join("/") +
				"$",
		);
		return { ...r, regex, keys };
	});
}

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
	private routes: CompiledRoute[];
	private hits = new Map<string, number[]>();
	/** pinging messages per channel per hour before pings are dropped */
	mentionCap: number;

	constructor(opts: { routes?: Route[]; mentionCap?: number } = {}) {
		this.routes = compile(opts.routes ?? ROUTES);
		this.mentionCap = opts.mentionCap ?? 60;
	}

	match(method: string, path: string): MatchedRoute | undefined {
		for (const r of this.routes) {
			if (r.method !== method) continue;
			const m = r.regex.exec(path);
			if (!m) continue;
			const params: Record<string, string> = {};
			// each key is a non-optional group, so it matched
			r.keys.forEach((k, i) => (params[k] = m[i + 1]!));
			return { route: r, params };
		}
		return undefined;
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
