// What the fake Discord records and answers: REST calls, route handlers, Discord's errors,
// which bot messages would ping, and responses held back by a test.

import { MessageFlags } from "discord-api-types/v10";
import type { RouteKey } from "../../src/edge-protocol/discord-routes.ts";
import { textOf } from "./text.ts";

/** Routes the fake answers that the bot's route table doesn't list (routeOutsideTable). */
export type OutsideRoute =
	| "GET /gateway/bot"
	| "PATCH /webhooks/:app/:token/messages/@original"
	| "DELETE /webhooks/:app/:token/messages/@original";

/** A route template the fake answers, as `METHOD /template`. */
export type FakeRoute = RouteKey | OutsideRoute;

/**
 * What a recorded call's `route` is: the route it matched, a third-party request
 * (`EXTERNAL host/path`), or a request no route matched (`UNROUTED METHOD /path`, answered
 * 501, and the test fails). A misspelled route in a test's comparison fails to compile.
 */
export type CallRoute = FakeRoute | `EXTERNAL ${string}` | `UNROUTED ${string}`;

/**
 * JSON the bot sent: a REST body, or an interaction response's `data`. Loose on purpose:
 * checks.ts validates it the way Discord does, and the fake and the tests read it field by
 * field (some 230 test sites), so a strict type would move a cast into each of them.
 */
export type SentJson = any;

/** One response to an interaction, in the order the bot sent them. */
export type InteractionReply = {
	kind: "callback" | "edit_original" | "delete_original" | "followup";
	/** the callback's type (4 reply, 5 deferred, 6 deferred update, 7 update, 9 modal…) */
	type?: number;
	data?: SentJson;
};

export type RecordedCall = {
	method: string;
	/** e.g. "/channels/123/messages" (without the /api/v10 prefix) */
	path: string;
	/** e.g. "POST /channels/:channel/messages" */
	route: CallRoute;
	params: Record<string, string>;
	query: Record<string, string>;
	body: SentJson;
	/** the Authorization header the request came with */
	authorization?: string;
	/** X-Audit-Log-Reason, decoded */
	auditLogReason?: string;
	status: number;
	/** wall-clock ms, for timing assertions */
	at: number;
	/** position in `calls`; compare against mark() for ordering */
	index: number;
};

export type RouteResult = { status: number; body?: unknown };
/** The `:name` segments of a route template, as an object of strings. */
export type RouteParams<T extends string> =
	T extends `${string}:${infer K}/${infer Rest}`
		? { [k in K]: string } & RouteParams<Rest>
		: T extends `${string}:${infer K}`
			? { [k in K]: string }
			: unknown;
export type RouteHandler<P = Record<string, string>> = (ctx: {
	params: P;
	query: Record<string, string>;
	body: SentJson;
}) => RouteResult | Promise<RouteResult>;

/** A bot message whose effective allowed_mentions would ping @everyone/@here or a role. */
export type RecordedPing = {
	route: FakeRoute;
	mentions: string[];
	/** the message's text (text.ts textOf) */
	content: string;
	allowed_mentions: unknown;
};

/**
 * What `allowed_mentions` lets a message ping, by Discord's rules: without it, everything
 * its text mentions; with it, the `parse` types plus the users and roles it lists.
 */
export function mentionRules(am: SentJson): {
	everyone: boolean;
	user: (id: string) => boolean;
	role: (id: string) => boolean;
} {
	const parse: string[] =
		am == null ? ["everyone", "roles", "users"] : (am.parse ?? []);
	return {
		everyone: parse.includes("everyone"),
		user: (id) => parse.includes("users") || (am?.users ?? []).includes(id),
		role: (id) => parse.includes("roles") || (am?.roles ?? []).includes(id),
	};
}

/**
 * What a message would ping, by `mentionRules`: the @everyone/@here and role mentions in
 * its text (the content and every components v2 text display). User pings are not tracked.
 */
export function effectivePings(body: SentJson): string[] {
	if (!body || typeof body !== "object") return [];
	const content = textOf(body);
	const allowed = mentionRules(body.allowed_mentions);
	const res: string[] = [];
	for (const m of content.matchAll(/@(everyone|here)/g)) {
		if (allowed.everyone) res.push("@" + m[1]);
	}
	for (const m of content.matchAll(/<@&(\d+)>/g)) {
		if (allowed.role(m[1]!)) res.push(`<@&${m[1]}>`);
	}
	return res;
}

export class DiscordError extends Error {
	constructor(
		public status: number,
		public code: number,
		message: string,
	) {
		super(message);
	}
}

export const EPHEMERAL: number = MessageFlags.Ephemeral;
/** A deferred interaction reply still "thinking". */
export const LOADING: number = MessageFlags.Loading;

/** Routes that create or edit a message as the bot (checked by checkPings). */
export const MESSAGE_ROUTES = new Set<FakeRoute>([
	"POST /channels/:channel/messages",
	"PATCH /channels/:channel/messages/:message",
	"POST /channels/:channel/threads",
	"POST /interactions/:interaction/:token/callback",
	"PATCH /webhooks/:app/:token/messages/@original",
	"POST /webhooks/:app/:token",
	"PATCH /webhooks/:app/:token/messages/:message",
]);

export class HeldResponses {
	private held = new Map<
		FakeRoute,
		{ done: Promise<void>; release(): void }
	>();
	/** Holds the route's answers until the returned function runs (or clear()). */
	hold(route: FakeRoute): () => void {
		this.held.get(route)?.release();
		let release!: () => void;
		const done = new Promise<void>((r) => (release = r));
		this.held.set(route, { done, release });
		return release;
	}
	/** Waits while the route is held. */
	async wait(route: FakeRoute): Promise<void> {
		await this.held.get(route)?.done;
	}
	/** Releases every held route. */
	clear(): void {
		for (const h of this.held.values()) h.release();
		this.held.clear();
	}
}
