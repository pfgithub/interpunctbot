// The bot's own emojis. Their pictures are in the repo (config/emojis/images, listed in
// config/emojis/app-emojis.json; `npm run emojis` explains), and the bot uploads them to
// its application (Discord's application emojis) at startup, the way it syncs its slash
// commands. Then no server has to keep them.
//
// The code and config keep writing the old server emojis (`<:success:508840840416854026>`):
// the REST client swaps each one for the application's copy on the way out, and swaps it
// back in what Discord returns and in the bot's own messages from the gateway, so features
// only ever see one id. Before the sync has run (tests, docs), or for a picture that isn't
// in the repo yet, the old emoji goes out unchanged.

import fs from "fs";
import path from "path";
import * as d from "discord-api-types/v10";
import type { REST } from "@discordjs/rest";
import { appPath } from "./paths";
import { log } from "./log";

type Manifest = Record<string, { was: string; animated?: true }>;
type Emoji = { id: string; name: string; animated: boolean };

/** old id → the application's copy, and the application's id → the old emoji */
const out = new Map<string, Emoji>();
const back = new Map<string, Emoji>();

const MARKUP = /<(a?):([A-Za-z0-9_~-]+):(\d{15,21})>/g;

function swap(map: Map<string, Emoji>, text: string): string {
	if (!map.size || !text.includes("<")) return text;
	return text.replace(MARKUP, (whole, _a, _name, id: string) => {
		const e = map.get(id);
		return e ? `<${e.animated ? "a" : ""}:${e.name}:${e.id}>` : whole;
	});
}

/** Every string in a payload swapped, and every `emoji: { id }` (components, reactions). */
function walk(map: Map<string, Emoji>, value: unknown, key = ""): unknown {
	if (typeof value === "string") return swap(map, value);
	if (Array.isArray(value)) return value.map((v) => walk(map, v));
	if (!value || typeof value !== "object") return value;
	// only JSON (a FormData, Buffer or the like goes as it is)
	const proto: unknown = Object.getPrototypeOf(value);
	if (proto != null && proto !== Object.prototype) return value;
	if (key === "emoji") {
		const id = (value as { id?: unknown }).id;
		const e = typeof id === "string" ? map.get(id) : undefined;
		if (e)
			return { ...value, id: e.id, name: e.name, animated: e.animated };
	}
	const copy: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(value)) copy[k] = walk(map, v, k);
	return copy;
}

/** A reaction route names its emoji as `name:id` in the path. */
function swapRoute(map: Map<string, Emoji>, route: string): string {
	return route.replace(/\/reactions\/([^/]+)/, (whole, part: string) => {
		const id = /:(\d+)$/.exec(decodeURIComponent(part))?.[1];
		const e = id ? map.get(id) : undefined;
		return e
			? `/reactions/${encodeURIComponent(`${e.name}:${e.id}`)}`
			: whole;
	});
}

/** Gateway events that can carry the bot's emojis back to it. */
const CARRIES = new Set<string>([
	d.GatewayDispatchEvents.MessageCreate,
	d.GatewayDispatchEvents.MessageUpdate,
	d.GatewayDispatchEvents.InteractionCreate,
]);

/** A gateway event with the application's emojis turned back into the old ones. */
export function fromGateway<T extends d.GatewayDispatchPayload>(event: T): T {
	if (!back.size || !CARRIES.has(event.t)) return event;
	return { ...event, d: walk(back, event.d) };
}

/** Makes the REST client send the application's emojis, and read back the old ones. */
export function swapEmojisIn(rest: REST): void {
	const request = rest.request.bind(rest);
	rest.request = async (options) => {
		if (!out.size) return request(options);
		const sent = {
			...options,
			fullRoute: swapRoute(
				out,
				options.fullRoute,
			) as typeof options.fullRoute,
			...(options.body !== undefined && {
				body: walk(out, options.body),
			}),
		};
		return walk(back, await request(sent));
	};
}

function manifest(): Manifest {
	return JSON.parse(
		fs.readFileSync(appPath("config/emojis/app-emojis.json"), "utf-8"),
	) as Manifest;
}

function picture(name: string, animated: boolean): string | undefined {
	const file = appPath(
		path.join(
			"config/emojis/images",
			`${name}.${animated ? "gif" : "png"}`,
		),
	);
	return fs.existsSync(file) ? file : undefined;
}

function use(list: Manifest, uploaded: d.APIApplicationEmoji[]): number {
	const byName = new Map(uploaded.map((e) => [e.name, e]));
	let missing = 0;
	for (const [name, e] of Object.entries(list)) {
		const mine = byName.get(name);
		if (!mine?.id) {
			if (picture(name, !!e.animated)) missing++;
			continue;
		}
		const copy = { id: mine.id, name, animated: !!mine.animated };
		out.set(e.was, copy);
		back.set(mine.id, { id: e.was, name, animated: !!e.animated });
	}
	return missing;
}

const RETRY_MS = 60_000;
const RETRIES = 10;

/**
 * Reads the application's emojis, and in the process that syncs (`upload`) first uploads
 * every picture that isn't there yet. The other processes read again later while some are
 * still missing, since that process may still be uploading them.
 */
export async function syncAppEmojis(
	rest: REST,
	app: string,
	upload: boolean,
	retries = RETRIES,
): Promise<void> {
	const list = manifest();
	const { items } = (await rest.get(
		d.Routes.applicationEmojis(app),
	)) as d.RESTGetAPIApplicationEmojisResult;
	if (upload) {
		const have = new Set(items.map((e) => e.name));
		for (const [name, e] of Object.entries(list)) {
			const file = picture(name, !!e.animated);
			if (have.has(name) || !file) continue;
			const type = e.animated ? "image/gif" : "image/png";
			const body: d.RESTPostAPIApplicationEmojiJSONBody = {
				name,
				image: `data:${type};base64,${fs.readFileSync(file).toString("base64")}`,
			};
			try {
				items.push(
					(await rest.post(d.Routes.applicationEmojis(app), {
						body,
					})) as d.APIApplicationEmoji,
				);
				log.info("application emojis: uploaded", { name });
			} catch (err) {
				log.warn("application emojis: upload failed", { name, err });
			}
		}
	}
	const missing = use(list, items);
	log.info("application emojis: ready", { count: out.size, missing });
	if (missing && !upload && retries > 0)
		setTimeout(() => {
			syncAppEmojis(rest, app, false, retries - 1).catch((err: unknown) =>
				log.warn("application emojis: reading failed", { err }),
			);
		}, RETRY_MS).unref();
}
