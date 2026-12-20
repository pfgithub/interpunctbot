// The bot's own emojis. Their pictures are in assets/emojis (name.png, or name.gif
// for an animated one), and the bot keeps its application's emojis (Discord's
// application emojis) the same as that folder, the way it syncs its slash commands: the
// first bot process uploads the new pictures and removes the emojis that are no longer
// there, and every process reads their ids alongside the bot, which doesn't wait for them
// (src/bot/main.ts): uploading hundreds of new pictures takes minutes. Until an emoji's id
// is known, messages show a stand-in for it (`emoji`). The code names them,
// emoji("success"), when it writes a message: never at import, which would keep the
// stand-in from before they're read.
//
// To change a picture, give it a new name, or delete the old emoji in the Developer Portal.

import { customEmojiMarkup } from "../../lib/emoji-markup";
import fs from "fs";
import path from "path";
import * as d from "discord-api-types/v10";
import type { DiscordRest } from "../../transport/discord-rest";
import { appPath } from "../../paths";
import { logger } from "../../observability/log";
import { sleep } from "../../lib/sleep";
import { MINUTE } from "../../lib/time-units";
import { Text } from "./markup";

const log = logger("app emojis");

const DIR = "assets/emojis";

/** name → animated, from the pictures in the repo; read on first use */
let pictureList: Map<string, boolean> | undefined;
function pictures(): Map<string, boolean> {
	pictureList ??= new Map(
		fs.readdirSync(appPath(DIR)).flatMap((file) => {
			const m = /^([A-Za-z0-9_]{2,32})\.(png|gif)$/.exec(file);
			return m ? [[m[1]!, m[2] === "gif"] as const] : [];
		}),
	);
	return pictureList;
}

/** name → the application's emoji id, once loaded */
const ids = new Map<string, string>();

/**
 * Whether this process reads the ids (a running bot; not tests, the demo or the docs, which
 * keep id 0 for every emoji).
 */
let reading = false;

/** Stand-ins for the emojis the bot's replies start with, while their ids aren't known. */
const UNICODE_STAND_INS: ReadonlyMap<string, string> = new Map([
	["success", "✅"],
	["warning", "⚠️"],
	["error", "❌"],
	["loading", "⏳"],
]);

function animated(name: string): boolean {
	const a = pictures().get(name);
	if (a === undefined) throw new Error(`No emoji ${name} in ${DIR}`);
	return a;
}

/** Whether assets/emojis has this emoji. */
export function hasEmoji(name: string): boolean {
	return pictures().has(name);
}

/**
 * The emoji in a message or on a button: `<:success:id>`, with the application's id, or 0
 * where the emojis aren't read (tests, the demo and docs). In a running bot whose ids aren't
 * read yet (or couldn't be, logged), a stand-in: a unicode emoji for the reply markers and
 * the loading emoji, else `:name:` as text, which a button leaves out
 * (src/bot/framework/message.ts).
 */
export function emoji(name: string): string {
	return emojiMarkdown(name);
}

/** The emoji as Text, for a catalog's md`…` (a string there would be escaped). */
export function emojiText(name: string): Text {
	return new Text(emojiMarkdown(name));
}

function emojiMarkdown(name: string): string {
	const id = ids.get(name);
	if (id === undefined && reading)
		return UNICODE_STAND_INS.get(name) ?? `:${name}:`;
	return customEmojiMarkup({
		name,
		id: id ?? "0",
		animated: animated(name),
	});
}

function upload(
	rest: DiscordRest,
	app: string,
	name: string,
): Promise<d.APIApplicationEmoji> {
	const { ext, type } = animated(name)
		? { ext: "gif", type: "image/gif" }
		: { ext: "png", type: "image/png" };
	const file = appPath(path.join(DIR, `${name}.${ext}`));
	const body: d.RESTPostAPIApplicationEmojiJSONBody = {
		name,
		image: `data:${type};base64,${fs.readFileSync(file).toString("base64")}`,
	};
	return rest.call("POST /applications/:app/emojis", {
		params: { app },
		body,
	});
}

async function list(
	rest: DiscordRest,
	app: string,
): Promise<d.APIApplicationEmoji[]> {
	const res = await rest.call("GET /applications/:app/emojis", {
		params: { app },
	});
	return res.items;
}

/** How long a process that doesn't sync keeps looking for the ones the other is uploading. */
const WAIT_MS = 30 * MINUTE;
/** how often it looks again meanwhile */
const POLL_MS = 10_000;
/** tries at reading the emojis, and the wait between them */
const TRIES = 5;
const RETRY_MS = 5_000;

/** Keeps the ids of these emojis, the ones the repo has. */
function keep(have: d.APIApplicationEmoji[]): void {
	for (const e of have)
		if (e.id && e.name && pictures().has(e.name)) ids.set(e.name, e.id);
}

const allRead = () => [...pictures().keys()].every((n) => ids.has(n));

/**
 * Reads the application's emoji ids; started alongside the bot, which uses each id as soon
 * as it's read. With `sync` (the first bot process), first keeps the ids the application
 * has, then uploads the pictures it doesn't have (keeping each new id) and removes the emojis
 * the repo no longer has; without it, keeps looking every 10 s while that process is still
 * uploading, for up to 30 minutes. A failure is tried again a few times, then logged, and
 * the emojis it couldn't read keep their stand-ins.
 */
export async function loadAppEmojis(
	rest: DiscordRest,
	opts: { sync: boolean },
): Promise<void> {
	reading = true;
	for (let tries = TRIES; ; tries--) {
		try {
			await readEmojis(rest, opts.sync);
			return;
		} catch (err) {
			if (tries <= 1) {
				log.error("loading failed", { err });
				return;
			}
			log.warn("loading failed, trying again", { err });
			await sleep(RETRY_MS);
		}
	}
}

async function readEmojis(rest: DiscordRest, sync: boolean): Promise<void> {
	const { id: app } = await rest.call("GET /applications/@me", {});
	const have = await list(rest, app);
	keep(have);
	if (sync) {
		for (const e of have)
			if (e.id && e.name && !pictures().has(e.name)) {
				await rest.call("DELETE /applications/:app/emojis/:emoji", {
					params: { app, emoji: e.id },
				});
				log.info("removed", { name: e.name });
			}
		for (const name of pictures().keys())
			if (!ids.has(name)) {
				keep([await upload(rest, app, name)]);
				log.info("uploaded", { name });
			}
	} else {
		const until = Date.now() + WAIT_MS;
		while (!allRead() && Date.now() < until) {
			await sleep(POLL_MS);
			keep(await list(rest, app));
		}
	}
	const missing = [...pictures().keys()].filter((n) => !ids.has(n));
	if (missing.length)
		log.warn("missing", {
			missing: missing.join(","),
		});
	log.info("loaded", { count: ids.size });
}
