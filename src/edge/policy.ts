// The edge's REST policy: what the bot process may ask Discord to do with the token.
//
// The bot (all the command and parsing code) never holds the token; it sends its REST
// calls to the edge (src/edge/rest-proxy.ts), which adds the token, but only for calls
// that pass this policy. A compromised bot can then only do what the features do:
//   - routes: only those in the route table (src/lib/discord-routes.ts). Anything else
//     (PATCH /users/@me, DELETE /guilds/:id, role edits, webhook creation, application
//     edits, …) is refused.
//   - mentions: a message without `allowed_mentions` gets `{ parse: [] }` (pings off unless
//     the call says whom, src/lib/allowed-mentions.ts). `parse: ["roles"]` is refused (no feature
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

import { keysOf } from "../lib/safekeys";
import { InteractionResponseType } from "discord-api-types/v10";
import {
	compileRoutes,
	DISCORD_ROUTES,
	matchRoute,
	type CompiledRoute,
	type MatchedRoute,
	type RouteInfo,
} from "../lib/discord-routes";
import { RateWindows } from "./rate-windows";

const HOUR_MS = 60 * 60_000;

export type PolicyOptions = {
	/** pinging messages per channel per hour before pings are dropped (default 60) */
	mentionCap?: number;
	/** allow the picture tests' routes (INTERPUNCT_PICTURE_TESTS); never in production */
	pictureTests?: boolean;
	/**
	 * The channel an interaction token was used in (./interactions.ts), so answers to
	 * interactions count against their channel's cap; unknown ones count per token.
	 */
	interactionChannel?: (token: string) => string | undefined;
};

/**
 * What the policy says about a message body: send `body` (the one checked, maybe with
 * pings turned off or dropped), or refuse it.
 */
export type MessageVerdict =
	| { ok: true; body: unknown; pingsDropped: boolean }
	| { ok: false; reason: string };

export class Policy {
	private readonly routes: CompiledRoute[];
	private readonly mentionCap: number;
	private readonly interactionChannel: PolicyOptions["interactionChannel"];
	private readonly windows = new RateWindows();

	constructor(opts: PolicyOptions = {}) {
		this.mentionCap = opts.mentionCap ?? 60;
		this.interactionChannel = opts.interactionChannel;
		// a route that's missing fails at runtime with "interpunct-edge: route not allowed";
		// the bot's REST client (src/transport/discord-rest.ts) only takes routes from the table
		this.routes = compileRoutes(
			keysOf(DISCORD_ROUTES).filter((key) => {
				const info: RouteInfo = DISCORD_ROUTES[key];
				return !info.testing || opts.pictureTests;
			}),
		);
	}

	/**
	 * The allowed route a request is for; `path` as normalizePath gives it. Its id params
	 * must be ids as Discord writes them (idParamsFit), so one id has one spelling and one
	 * rate-cap key.
	 */
	match(method: string, path: string): MatchedRoute | undefined {
		const m = matchRoute(method, path, this.routes);
		return m && idParamsFit(m) ? m : undefined;
	}

	/** Counts the call against its route's rate cap; false if it is over the cap. */
	countAgainstCap(m: MatchedRoute, now = Date.now()): boolean {
		const cap = m.info.cap;
		if (!cap) return true;
		// eslint-disable-next-line local/no-proto-key-lookup -- cap.per is a parameter name from the route table
		const per = cap.per ? m.params[cap.per] : "";
		return this.windows.take(
			`cap ${m.key} ${per}`,
			cap.limit,
			cap.windowMs,
			now,
		);
	}

	/**
	 * Applies the mention rules to a message body (an interaction response's message, for
	 * the interaction routes): the body to send, with pings off when it doesn't say and
	 * dropped past the channel's mention cap, or why it's refused. `body` isn't changed.
	 */
	checkMessage(
		m: MatchedRoute,
		body: unknown,
		now = Date.now(),
	): MessageVerdict {
		if (m.info.message !== "interaction")
			return this.checkMentions(m, body, now);
		if (!isObject(body) || !ANSWER_TYPES.has(body.type))
			return { ok: false, reason: "unknown interaction response type" };
		// only these two response types carry a message
		if (
			body.type !== T.ChannelMessageWithSource &&
			body.type !== T.UpdateMessage
		)
			return { ok: true, body, pingsDropped: false };
		const v = this.checkMentions(m, body.data, now);
		return v.ok ? { ...v, body: { ...body, data: v.body } } : v;
	}

	/** The mention rules for one message (checkMessage). */
	private checkMentions(
		m: MatchedRoute,
		msg: unknown,
		now: number,
	): MessageVerdict {
		const send = (body: unknown, pingsDropped = false): MessageVerdict => ({
			ok: true,
			body,
			pingsDropped,
		});
		if (!isObject(msg)) return send(msg);
		const am = msg.allowed_mentions;
		if (am == null)
			return send({ ...msg, allowed_mentions: { parse: [] } });
		if (!isObject(am))
			return { ok: false, reason: "allowed_mentions is not an object" };
		const parse = am.parse ?? [];
		if (
			!Array.isArray(parse) ||
			!parse.every(
				(p) => p === "everyone" || p === "users" || p === "roles",
			)
		)
			return { ok: false, reason: "bad allowed_mentions.parse" };
		if (parse.includes("roles"))
			return { ok: false, reason: "allowed_mentions.parse roles" };
		const roles = am.roles ?? [];
		if (!Array.isArray(roles) || !roles.every((r) => typeof r === "string"))
			return { ok: false, reason: "bad allowed_mentions.roles" };

		const text = pingableText(msg);
		const pingsEveryone =
			parse.includes("everyone") && /@(everyone|here)/.test(text);
		const pingsRole = roles.some((r) => text.includes(`<@&${r}>`));
		if (!pingsEveryone && !pingsRole) return send(msg);
		const where = this.capKey(m);
		if (
			this.windows.take(`mention ${where}`, this.mentionCap, HOUR_MS, now)
		)
			return send(msg);
		// over the cap: send it, without the ping
		return send(
			{
				...msg,
				allowed_mentions: {
					...am,
					parse: parse.filter((p) => p !== "everyone"),
					roles: [],
				},
			},
			true,
		);
	}

	/** Whose mention cap a message counts against: its channel's, as far as it's known. */
	private capKey(m: MatchedRoute): string {
		if (m.params.channel !== undefined) return m.params.channel;
		const token = m.params.token;
		if (token === undefined) return "";
		return this.interactionChannel?.(token) ?? "token " + token;
	}

	/** Forgets old counters (call every few minutes). */
	sweep(now = Date.now()): void {
		this.windows.sweep(HOUR_MS, now);
	}
}

/**
 * A path of RFC 3986's path characters only (unreserved, percent-encoded, sub-delims, ":"
 * and "@"). Anything else ("#", "?", spaces, "\\", non-ASCII) an HTTP client may cut at
 * or rewrite, so Discord could see another route than the one checked.
 */
const PATH_CHARS = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=:@/]|%[0-9A-Fa-f]{2})*$/;

/** A snowflake as Discord writes it: no leading zero, no escapes, at most 20 digits. */
const ID = /^[1-9]\d{0,19}$/;

/**
 * Whether a matched route's params are ids where they name one. Not ids: an interaction or
 * webhook token, a reaction's emoji (its name, or name:id) and a webhook message's
 * "@original" (the interaction's first answer).
 */
function idParamsFit(m: MatchedRoute): boolean {
	return Object.entries(m.params).every(([name, value]) => {
		if (name === "token") return true;
		if (name === "emoji" && m.template.includes("/reactions/")) return true;
		if (
			name === "message" &&
			value === "@original" &&
			m.template.startsWith("/webhooks/")
		)
			return true;
		return ID.test(value);
	});
}

/**
 * The path without the API prefix and version ("/api/v10/channels/1/messages" →
 * "/channels/1/messages"), with "@" unescaped, or undefined for a malformed path.
 */
export function normalizePath(rawPath: string): string | undefined {
	if (!PATH_CHARS.test(rawPath)) return undefined;
	const p = rawPath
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

/**
 * The text of a message whose mentions Discord pings: its content and its components
 * (a components v2 message's Text Displays ping like content). The components go in
 * whole, as JSON: a mention in a label or a custom_id is counted too, which only errs
 * towards the cap.
 */
function pingableText(msg: Record<string, unknown>): string {
	const content = typeof msg.content === "string" ? msg.content : "";
	return msg.components === undefined
		? content
		: content + "\n" + JSON.stringify(msg.components);
}

/** The interaction response types the bot sends; it has no use for the others (checkMessage). */
const T = InteractionResponseType;
const ANSWER_TYPES = new Set<unknown>([
	T.ChannelMessageWithSource,
	T.DeferredChannelMessageWithSource,
	T.DeferredMessageUpdate,
	T.UpdateMessage,
	T.ApplicationCommandAutocompleteResult,
	T.Modal,
]);

function isObject(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v != null && !Array.isArray(v);
}
