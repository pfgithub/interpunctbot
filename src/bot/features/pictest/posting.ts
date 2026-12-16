// Posting a picture to see what Discord makes of it, and asking Discord to refresh signed
// links: on the bot's own REST client, so the reports show what Discord sent back.

import { durationFormat } from "../../../lib/duration-format";
import { sleep } from "../../../lib/sleep";
import { ComponentType, MessageFlags } from "discord-api-types/v10";
import type { DiscordRest } from "../../../transport/discord-rest";
import { signature } from "./links";
import { describePictures } from "./message-pictures";
import type { Watches } from "./watch";

/** a posted picture's message, or why Discord refused it */
export type Sent = { label: string } & ({ id: string } | { error: string });

/** how long Discord gets to load a posted picture before the report reads it back */
const LOAD_WAIT_MS = 4000;

/** a components v2 message: a line of text and a gallery of one picture */
export async function postPicture(
	rest: DiscordRest,
	channelId: string,
	label: string,
	url: string,
	file?: { name: string; data: Uint8Array },
): Promise<Sent> {
	try {
		const sent = await rest.call("POST /channels/:channel/messages", {
			params: { channel: channelId },
			body: {
				flags: MessageFlags.IsComponentsV2,
				allowed_mentions: { parse: [] },
				components: [
					{
						type: ComponentType.TextDisplay,
						content: `**${label}**`,
					},
					{
						type: ComponentType.MediaGallery,
						items: [{ media: { url } }],
					},
				],
			},
			files: file ? [{ name: file.name, data: file.data }] : undefined,
		});
		return { id: sent.id, label };
	} catch (e) {
		return { label, error: e instanceof Error ? e.message : String(e) };
	}
}

/**
 * Posts each, waits for Discord to load the pictures, then shows what each holds and
 * watches it for Message Updates.
 */
export async function postAndReport(
	rest: DiscordRest,
	watches: Watches,
	channelId: string,
	posts: (() => Promise<Sent>)[],
): Promise<string[]> {
	const sent: Sent[] = [];
	for (const p of posts) sent.push(await p());
	await sleep(LOAD_WAIT_MS);
	const lines: string[] = [];
	for (const s of sent) {
		if ("error" in s) {
			lines.push(`**${s.label}**: Discord refused it: ${s.error}`);
			continue;
		}
		const m = await rest.call("GET /channels/:channel/messages/:message", {
			params: { channel: channelId, message: s.id },
		});
		const now = describePictures(m);
		lines.push(
			`**${s.label}** (message ${s.id}), ${durationFormat(LOAD_WAIT_MS)} later:`,
			...now,
		);
		watches.watchMessage(s.id, channelId, s.label, now.join("\n"));
	}
	return lines;
}

/** Discord's refreshed links for `urls` (POST /attachments/refresh-urls), as report lines */
export async function refreshLinks(
	rest: DiscordRest,
	urls: string[],
): Promise<string[]> {
	try {
		const res = await rest.call("POST /attachments/refresh-urls", {
			body: { attachment_urls: urls },
		});
		const got = res.refreshed_urls ?? [];
		if (!got.length) return ["• Discord refreshed none of them"];
		return got.map(
			(r) =>
				`• <${r.original}>\n  → <${r.refreshed}> (${signature(r.refreshed)})`,
		);
	} catch (e) {
		return [
			`• refresh refused: ${e instanceof Error ? e.message : String(e)}`,
		];
	}
}
