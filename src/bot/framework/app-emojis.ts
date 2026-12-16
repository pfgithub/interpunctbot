// The bot's own emojis. Their pictures are in assets/emojis (name.png, or name.gif
// for an animated one), and the bot keeps its application's emojis (Discord's
// application emojis) the same as that folder, the way it syncs its slash commands: the
// first bot process uploads the new pictures and removes the emojis that are no longer
// there, and every process reads their ids before the bot starts (src/bot/main.ts). The
// code names them, emoji("success"), when it writes a message: never at import, which would
// keep the id "0" from before they're read.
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
 * where the emojis aren't loaded (tests, the demo and docs, or a failed load, logged).
 */
export function emoji(name: string): string {
	return emojiMarkdown(name);
}

/** The emoji as Text, for a catalog's md`…` (a string there would be escaped). */
export function emojiText(name: string): Text {
	return new Text(emojiMarkdown(name));
}

function emojiMarkdown(name: string): string {
	return customEmojiMarkup({
		name,
		id: ids.get(name) ?? "0",
		animated: animated(name),
	});
}

function upload(
	rest: DiscordRest,
	app: string,
	name: string,
): Promise<unknown> {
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

/** How long a process that doesn't sync waits for the one that does to upload them all. */
const WAIT_MS = 10 * MINUTE;
/** how often it looks again while it waits */
const POLL_MS = 10_000;
/** tries at reading the emojis, and the wait between them */
const TRIES = 5;
const RETRY_MS = 5_000;

/** The names of the application's emojis. */
const namesOf = (have: d.APIApplicationEmoji[]) =>
	new Set(have.map((e) => e.name));

const allThere = (have: d.APIApplicationEmoji[]) => {
	const names = namesOf(have);
	return [...pictures().keys()].every((n) => names.has(n));
};

/**
 * Reads the application's emoji ids. With `sync` (the first bot process), first uploads the
 * pictures the application doesn't have and removes the emojis the repo no longer has;
 * without it, waits while that process is still uploading. A failure is tried again a few
 * times, then logged, and the bot starts anyway, with id "0" for the emojis it couldn't read.
 */
export async function loadAppEmojis(
	rest: DiscordRest,
	opts: { sync: boolean },
): Promise<void> {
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
	let have = await list(rest, app);
	if (sync) {
		for (const e of have)
			if (e.id && e.name && !pictures().has(e.name)) {
				await rest.call("DELETE /applications/:app/emojis/:emoji", {
					params: { app, emoji: e.id },
				});
				log.info("removed", { name: e.name });
			}
		const names = namesOf(have);
		for (const name of pictures().keys())
			if (!names.has(name)) {
				await upload(rest, app, name);
				log.info("uploaded", { name });
			}
		have = await list(rest, app);
	} else {
		const until = Date.now() + WAIT_MS;
		while (!allThere(have) && Date.now() < until) {
			await sleep(POLL_MS);
			have = await list(rest, app);
		}
	}
	for (const e of have) if (e.id && e.name) ids.set(e.name, e.id);
	const missing = [...pictures().keys()].filter((n) => !ids.has(n));
	if (missing.length)
		log.warn("missing", {
			missing: missing.join(","),
		});
	log.info("loaded", { count: ids.size });
}
