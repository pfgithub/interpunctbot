// What the fake Discord records and answers: REST calls, route handlers, Discord's errors,
// which bot messages would ping, and responses held back by a test.

export type RecordedCall = {
	method: string;
	/** e.g. "/channels/123/messages" (without the /api/v10 prefix) */
	path: string;
	/** e.g. "POST /channels/:channel_id/messages" */
	route: string;
	params: Record<string, string>;
	query: Record<string, string>;
	body: any;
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
	body: any;
}) => RouteResult | Promise<RouteResult>;

/** A bot message whose effective allowed_mentions would ping @everyone/@here or a role. */
export type RecordedPing = {
	route: string;
	mentions: string[];
	content: string;
	allowed_mentions: unknown;
};

/**
 * What a message would ping, by Discord's rules: no `allowed_mentions` means
 * parse everything in the content; otherwise only the `parse` types plus the
 * listed `roles` ids. (User pings are not tracked.)
 */
export function effectivePings(body: any): string[] {
	if (!body || typeof body.content !== "string") return [];
	const content: string = body.content;
	const am = body.allowed_mentions;
	const parse: string[] =
		am == null ? ["everyone", "roles", "users"] : (am.parse ?? []);
	const res: string[] = [];
	for (const m of content.matchAll(/@(everyone|here)/g)) {
		if (parse.includes("everyone")) res.push("@" + m[1]);
	}
	for (const m of content.matchAll(/<@&(\d+)>/g)) {
		if (parse.includes("roles") || (am?.roles ?? []).includes(m[1]))
			res.push(`<@&${m[1]}>`);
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

export const EPHEMERAL = 1 << 6;
/** A deferred interaction reply still "thinking". */
export const LOADING = 1 << 7;

/** Routes that create or edit a message as the bot (checked by checkPings). */
export const MESSAGE_ROUTES = new Set([
	"POST /channels/:channel_id/messages",
	"PATCH /channels/:channel_id/messages/:message_id",
	"POST /interactions/:interaction_id/:token/callback",
	"PATCH /webhooks/:app/:token/messages/@original",
	"POST /webhooks/:app/:token",
	"PATCH /webhooks/:app/:token/messages/:message_id",
]);

export class HeldResponses {
	private held = new Map<string, { done: Promise<void>; release(): void }>();
	/** Holds the route's answers until the returned function runs (or clear()). */
	hold(route: string): () => void {
		this.held.get(route)?.release();
		let release!: () => void;
		const done = new Promise<void>((r) => (release = r));
		this.held.set(route, { done, release });
		return release;
	}
	/** Waits while the route is held. */
	async wait(route: string): Promise<void> {
		await this.held.get(route)?.done;
	}
	/** Releases every held route. */
	clear(): void {
		for (const h of this.held.values()) h.release();
		this.held.clear();
	}
}
