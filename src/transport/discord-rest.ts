// The bot's Discord REST client: one method, `call`, that takes a route from the route table
// (src/edge-protocol/discord-routes.ts) with that route's params, body, query and files, and returns its
// result type. A route that isn't in the table doesn't compile; the edge's allowlist is the
// same table, so a call that compiles is one the edge lets through.
//
//   const sent = await rest.call("POST /channels/:channel/messages", {
//   	params: { channel: channelId },
//   	body: { content: "hi", allowed_mentions: { parse: [] } },
//   });

import {
	makeURLSearchParams,
	type RawFile,
	type REST,
	type RequestMethod,
} from "@discordjs/rest";
import {
	DISCORD_ROUTES,
	splitRouteKey,
	type RouteKey,
} from "../edge-protocol/discord-routes";
import { ownGet } from "../lib/safekeys";
import { recordTrees } from "./text-trees";

type IO<K extends RouteKey> = NonNullable<(typeof DISCORD_ROUTES)[K]["io"]>;
type Template<K extends RouteKey> = K extends `${string} ${infer T}`
	? T
	: never;
type ParamNames<T extends string> = T extends `${string}:${infer P}/${infer R}`
	? P | ParamNames<R>
	: T extends `${string}:${infer P}`
		? P
		: never;

/** What a call to route K takes. */
export type RouteRequest<K extends RouteKey> = ([
	ParamNames<Template<K>>,
] extends [never]
	? { params?: undefined }
	: { params: Record<ParamNames<Template<K>>, string> }) &
	(IO<K> extends { body: infer B } ? { body: B } : { body?: undefined }) &
	(IO<K> extends { query: infer Q } ? { query?: Q } : { query?: undefined }) &
	(IO<K> extends { files: true }
		? { files?: RawFile[] | undefined }
		: { files?: undefined }) &
	(IO<K> extends { reason: true }
		? { reason?: string | undefined }
		: { reason?: undefined });

/** What a call to route K returns. */
export type RouteResult<K extends RouteKey> =
	IO<K> extends { result: infer R } ? R : undefined;

/** A path segment: encoded, but "@" kept ("@original", "@me") as Discord's routes write it. */
const segment = (v: string) => encodeURIComponent(v).replace(/%40/g, "@");

export class DiscordRest {
	constructor(private readonly rest: REST) {}

	/** Discord's CDN URLs (avatars, emojis). */
	get cdn(): REST["cdn"] {
		return this.rest.cdn;
	}

	async call<K extends RouteKey>(
		route: K,
		req: RouteRequest<K>,
	): Promise<RouteResult<K>> {
		const { method, template } = splitRouteKey(route);
		const params: Record<string, string> = req.params ?? {};
		const path = template.replace(/:([a-z]+)/g, (_, name: string) => {
			const v = ownGet(params, name);
			if (v === undefined) throw new Error(`${route}: no ${name}`);
			return segment(v);
		});
		return (await this.rest.request({
			method: method as RequestMethod,
			fullRoute: path as `/${string}`,
			body: req.body,
			files: req.files,
			reason: req.reason,
			headers: recordTrees(req.body, req),
			query:
				req.query === undefined
					? undefined
					: makeURLSearchParams(req.query as object),
		})) as RouteResult<K>;
	}
}
