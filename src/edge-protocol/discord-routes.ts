// Every Discord REST route the bot calls, in one table: what each is for, what the edge's
// policy does with it, and (as types only) what it sends and gets back.
//
//   - the edge's allowlist (src/edge/policy.ts): the routes the bot processes may call, with
//     their mention checks, rate caps and authorization
//   - the metrics' route labels (src/observability/bot-metrics.ts, src/edge/rest-proxy.ts)
//   - the bot's REST client (src/transport/discord-rest.ts), whose `call` only takes a route
//     from this table, with that route's params, body and result types
//
// A route is "METHOD /path/:param/…"; ":x" matches one path segment (never "@me"). Adding a
// call to a new route means adding it here, which is where the edge's policy is reviewed.
// The edge's own call (GET /gateway/bot, src/edge/gateway.ts) isn't here: the bot may not make
// it. Imports types only: the edge runs this in the process that has the token.

import { keysOf } from "../lib/safekeys";
import { HOUR, MINUTE } from "../lib/time-units";
import type * as d from "discord-api-types/v10";

/** What the edge's policy does with a route (src/edge/policy.ts). */
type RouteInfo = {
	/** what calls it, and why */
	for: string;
	/**
	 * the message body is checked for mentions (src/edge/policy.ts checkMessage): the body,
	 * an interaction response's message, or a new thread's first message (`message`)
	 */
	message?: "body" | "interaction" | "thread";
	/** rate cap: at most `limit` calls per `windowMs`, per value of the `per` param (or globally) */
	cap?: { per?: string; limit: number; windowMs: number };
	/** sent without the bot's Authorization header (interaction tokens) */
	noAuth?: boolean;
};

/** A route's request and response, for the bot's REST client. */
export type RouteIO = {
	body?: unknown;
	query?: object;
	/** what the call returns (nothing if absent) */
	result?: unknown;
	/** the call may attach files */
	files?: true;
	/** the call may set an audit log reason */
	reason?: true;
};

/** A table entry; `io` exists only as a type. */
type Entry<IO extends RouteIO> = RouteInfo & { readonly io?: IO };
const route = <IO extends RouteIO = object>(info: RouteInfo): Entry<IO> => info;

export const DISCORD_ROUTES = {
	// the application
	"GET /applications/@me": route<{
		result: d.RESTGetCurrentApplicationResult;
	}>({
		for: "the application's id, for its emojis (src/bot/framework/app-emojis.ts)",
	}),
	"GET /applications/:app/commands": route<{
		result: d.RESTGetAPIApplicationCommandsResult;
	}>({ for: "slash command sync: the registered commands" }),
	"POST /applications/:app/commands": route<{
		body: d.RESTPostAPIApplicationCommandsJSONBody;
		result: d.RESTPostAPIApplicationCommandsResult;
	}>({
		for: "slash command sync: create a command (it overwrites one of the same name)",
	}),
	"DELETE /applications/:app/commands/:command": route({
		for: "slash command sync: delete a command",
	}),
	"GET /applications/:app/emojis": route<{
		result: d.RESTGetAPIApplicationEmojisResult;
	}>({ for: "the bot's own emojis (src/bot/framework/app-emojis.ts)" }),
	"POST /applications/:app/emojis": route<{
		body: d.RESTPostAPIApplicationEmojiJSONBody;
		result: d.RESTPostAPIApplicationEmojiResult;
	}>({
		for: "upload one of the bot's emojis",
		cap: { limit: 1000, windowMs: HOUR },
	}),
	"DELETE /applications/:app/emojis/:emoji": route({
		for: "remove one of the bot's old emojis",
		cap: { limit: 1000, windowMs: HOUR },
	}),

	// messages
	"GET /channels/:channel/messages": route<{
		query: d.RESTGetAPIChannelMessagesQuery;
		result: d.RESTGetAPIChannelMessagesResult;
	}>({ for: "discord.messages (purge)" }),
	"POST /channels/:channel/messages": route<{
		body: d.RESTPostAPIChannelMessageJSONBody;
		result: d.RESTPostAPIChannelMessageResult;
		files: true;
	}>({ for: "discord.send, discord.dm", message: "body" }),
	"GET /channels/:channel/messages/:message": route<{
		result: d.RESTGetAPIChannelMessageResult;
	}>({ for: "discord.fetchMessage" }),
	"PATCH /channels/:channel/messages/:message": route<{
		body: d.RESTPatchAPIChannelMessageJSONBody;
		result: d.RESTPatchAPIChannelMessageResult;
		files: true;
	}>({
		for: "discord.edit, discord.editText; the restart notice (src/bot/features/debug/restart.ts)",
		message: "body",
	}),
	"DELETE /channels/:channel/messages/:message": route<{ reason: true }>({
		for: "discord.deleteMessages; timed deletes (autodelete); pictures Discord marks as sensitive",
	}),
	"POST /channels/:channel/messages/bulk-delete": route<{
		body: d.RESTPostAPIChannelMessagesBulkDeleteJSONBody;
		reason: true;
	}>({ for: "discord.deleteMessages (purge, more than one message)" }),
	"POST /channels/:channel/messages/:message/crosspost": route<{
		result: d.RESTPostAPIChannelMessageCrosspostResult;
	}>({
		for: "autodelete's publish rule (src/bot/features/autodelete/index.ts)",
	}),
	"POST /channels/:channel/typing": route({
		for: "discord.typing (trivia, random word)",
	}),

	// reactions
	"GET /channels/:channel/messages/:message/reactions/:emoji": route<{
		query: d.RESTGetAPIChannelMessageReactionUsersQuery;
		result: d.RESTGetAPIChannelMessageReactionUsersResult;
	}>({ for: "discord.reactionUsers (tickets)" }),
	"PUT /channels/:channel/messages/:message/reactions/:emoji/@me": route({
		for: "discord.react",
	}),
	"DELETE /channels/:channel/messages/:message/reactions/:emoji/@me": route({
		for: "discord.unreact",
	}),
	"DELETE /channels/:channel/messages/:message/reactions/:emoji/:user": route(
		{
			for: "discord.removeReaction (tickets, trivia)",
		},
	),

	// channels (tickets, channel commands): overwrites are set with PATCH, not one by one
	"GET /channels/:channel": route<{ result: d.RESTGetAPIChannelResult }>({
		for: "discord.fetchChannel (tickets)",
	}),
	"PATCH /channels/:channel": route<{
		body: d.RESTPatchAPIChannelJSONBody;
		result: d.RESTPatchAPIChannelResult;
		reason: true;
	}>({ for: "discord.editChannel (tickets), discord.setSlowmode" }),
	"DELETE /channels/:channel": route<{
		result: d.RESTDeleteAPIChannelResult;
		reason: true;
	}>({
		for: "discord.deleteChannel (closing a ticket)",
		cap: { limit: 60, windowMs: MINUTE },
	}),
	"POST /channels/:channel/threads": route<{
		body: d.RESTPostAPIGuildForumThreadsJSONBody;
		result: d.RESTPostAPIGuildForumThreadsResult;
	}>({
		for: "discord.createForumPost (a ticket's post in the transcripts forum)",
		message: "thread",
		cap: { per: "channel", limit: 30, windowMs: MINUTE },
	}),
	"POST /guilds/:guild/channels": route<{
		body: d.RESTPostAPIGuildChannelJSONBody;
		result: d.RESTPostAPIGuildChannelResult;
		reason: true;
	}>({
		for: "discord.createChannel (opening a ticket)",
		cap: { per: "guild", limit: 30, windowMs: MINUTE },
	}),

	// guilds, members, roles
	"GET /guilds/:guild": route<{ result: d.RESTGetAPIGuildResult }>({
		for: "whether the bot is still in a server (src/jobs/guild-deletion.ts, through src/bot/app.ts)",
	}),
	"GET /guilds/:guild/members/:user": route<{
		result: d.RESTGetAPIGuildMemberResult;
	}>({ for: "discord.member" }),
	"GET /guilds/:guild/roles/member-counts": route<{
		result: d.RESTGetAPIGuildRoleMemberCountsResult;
	}>({ for: "discord.roleMemberCounts (the stats command)" }),
	"PUT /guilds/:guild/members/:user/roles/:role": route<{ reason: true }>({
		for: "discord.addRole (panels, quickrank)",
	}),
	"DELETE /guilds/:guild/members/:user/roles/:role": route<{ reason: true }>({
		for: "discord.removeRole (panels, quickrank)",
	}),
	"PUT /guilds/:guild/bans/:user": route<{
		body: d.RESTPutAPIGuildBanJSONBody;
		reason: true;
	}>({
		for: "discord.ban (autoban)",
		cap: { per: "guild", limit: 30, windowMs: MINUTE },
	}),
	"DELETE /guilds/:guild/bans/:user": route<{ reason: true }>({
		for: "discord.unban (autoban's Unban)",
	}),
	"GET /guilds/:guild/emojis/:emoji": route<{
		result: d.RESTGetAPIGuildEmojiResult;
	}>({ for: "discord.emoji (emoji restrictions, quickrank)" }),
	"PATCH /guilds/:guild/emojis/:emoji": route<{
		body: d.RESTPatchAPIGuildEmojiJSONBody;
		result: d.RESTPatchAPIGuildEmojiResult;
		reason: true;
	}>({ for: "discord.setEmojiRoles (emoji restrictions)" }),

	// users, DMs
	"GET /users/:user": route<{ result: d.RESTGetAPIUserResult }>({
		for: "discord.user",
	}),
	"POST /users/@me/channels": route<{
		body: d.RESTPostAPICurrentUserCreateDMChannelJSONBody;
		result: d.RESTPostAPICurrentUserCreateDMChannelResult;
	}>({
		for: "discord.dm (remindme, the note to a ticket's owner when it closes)",
		cap: { limit: 120, windowMs: MINUTE },
	}),

	// interactions: authorized by the interaction token, not the bot token
	"POST /interactions/:interaction/:token/callback": route<{
		body: d.RESTPostAPIInteractionCallbackJSONBody;
		query: d.RESTPostAPIInteractionCallbackQuery;
		// with_response: the interaction and the reply's message; else nothing
		result: d.RESTPostAPIInteractionCallbackWithResponseResult | undefined;
		files: true;
	}>({
		for: "an interaction's initial response",
		message: "interaction",
		noAuth: true,
	}),
	"PATCH /webhooks/:app/:token/messages/:message": route<{
		body: d.RESTPatchAPIWebhookWithTokenMessageJSONBody;
		result: d.RESTPatchAPIWebhookWithTokenMessageResult;
		files: true;
	}>({
		for: "edit an interaction's response",
		message: "body",
		noAuth: true,
	}),
	"DELETE /webhooks/:app/:token/messages/:message": route({
		for: "delete an interaction's response",
		noAuth: true,
	}),
	"POST /webhooks/:app/:token": route<{
		body: d.RESTPostAPIWebhookWithTokenJSONBody;
		query: d.RESTPostAPIWebhookWithTokenQuery;
		// wait: the message sent; else nothing
		result: d.RESTPostAPIWebhookWithTokenWaitResult | undefined;
		files: true;
	}>({
		for: "an interaction's follow-up message",
		message: "body",
		noAuth: true,
	}),
} satisfies Record<`${Method} /${string}`, Entry<RouteIO>>;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RouteKey = keyof typeof DISCORD_ROUTES;

// ---- matching paths --------------------------------------------------------------------

export type MatchedRoute = {
	key: RouteKey;
	method: Method;
	/** e.g. "/channels/:channel/messages/:message" */
	template: string;
	info: RouteInfo;
	/** each `:name` in the template, by name */
	params: ReadonlyMap<string, string>;
};

/** A route ready for matchRoute (compileRoutes). */
export type CompiledRoute = Omit<MatchedRoute, "params"> & {
	regex: RegExp;
	paramNames: string[];
};

/** Splits "METHOD /template". */
export function splitRouteKey(key: RouteKey): {
	method: Method;
	template: string;
} {
	const i = key.indexOf(" ");
	return { method: key.slice(0, i) as Method, template: key.slice(i + 1) };
}

/** Compiles route keys for matchRoute (the edge compiles only what its policy allows). */
export function compileRoutes(keys: readonly RouteKey[]): CompiledRoute[] {
	return keys.map((key) => {
		const { method, template } = splitRouteKey(key);
		const params: string[] = [];
		const regex = new RegExp(
			"^" +
				template
					.split("/")
					.map((seg) => {
						if (seg.startsWith(":")) {
							params.push(seg.slice(1));
							// never "@me": a route about the bot itself names it (/users/@me/channels)
							return "(?!@me(?:/|$))([^/]+)";
						}
						return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
					})
					.join("/") +
				"$",
		);
		return {
			key,
			method,
			template,
			info: DISCORD_ROUTES[key],
			regex,
			paramNames: params,
		};
	});
}

const ALL = compileRoutes(keysOf(DISCORD_ROUTES));

/**
 * The route a request is for, in `routes` (default: the whole table). `method` undefined
 * matches any method. `path` is without the API prefix and query ("/channels/1/messages").
 */
export function matchRoute(
	method: string | undefined,
	path: string,
	routes: readonly CompiledRoute[] = ALL,
): MatchedRoute | undefined {
	for (const r of routes) {
		if (method !== undefined && r.method !== method) continue;
		const m = r.regex.exec(path);
		if (!m) continue;
		// each param is a non-optional group, so it matched
		const params = new Map(
			r.paramNames.map((name, i) => [name, m[i + 1]!]),
		);
		return {
			key: r.key,
			method: r.method,
			template: r.template,
			info: r.info,
			params,
		};
	}
	return undefined;
}
