// Transcripts: each message sent in a ticket (the bot's own too) is copied to the server's
// transcripts channel as it's sent, so the record stays after the ticket is deleted. A copy is
// one message: a small line saying whose ticket and who wrote, then the text (a card of the
// bot's as its text), its embeds and its files, uploaded again (Discord's links to the
// originals stop working).
//
// Files Discord's content scanning marks as sensitive are left out, and the copy says so: a
// file already marked when it's sent isn't copied, and a copy Discord marks later (in the 15
// minutes the bot watches it, framework/sensitive.ts) loses the file. A spoiler stays one.

import type * as d from "discord-api-types/v10";
import { AttachmentFlags, ChannelType } from "discord-api-types/v10";
import {
	type BackgroundCtx,
	type Catalog,
	code,
	type Embed,
	embed,
	MAX_EMBEDS,
	mention,
	message,
	type MessagePayload,
	joinText,
	MAX_CONTENT,
	splitText,
	type Text,
	userMarkdown,
	userPlain,
	type Upload,
	type View,
	Plain,
	plainOf,
} from "../../framework";
import { logger } from "../../../observability/log";
import { isRecord } from "../../../lib/is-record";
import { topicOwner } from "./channel";
import { whoseTicket } from "./logs";
import type { ChannelId } from "../../../lib/snowflake";

const log = logger("tickets");

/** A received embed as the framework sends one: its text as it was (no escaping). */
function copyEmbed(e: d.APIEmbed): Embed {
	return embed({
		title: e.title === undefined ? undefined : userMarkdown(e.title),
		description:
			e.description === undefined
				? undefined
				: userMarkdown(e.description),
		url: e.url,
		timestamp: e.timestamp,
		color: e.color,
		footer: e.footer && {
			text: userPlain(e.footer.text),
			iconUrl: e.footer.icon_url,
		},
		image: e.image?.url,
		thumbnail: e.thumbnail?.url,
		author: e.author && {
			name: userPlain(e.author.name),
			url: e.author.url,
			iconUrl: e.author.icon_url,
		},
		fields: e.fields?.map((f) => ({
			name: userMarkdown(f.name),
			value: userMarkdown(f.value),
			inline: f.inline,
		})),
	});
}

/**
 * The largest attachment copied: Discord's upload limit for a bot in a server without boosts
 * (a larger one couldn't be uploaded again anyway). A copy's files together stay under it too.
 */
const MAX_COPIED_BYTES = 10 * 1024 * 1024;
/** Discord allows this many files on a message */
const MAX_FILES = 10;
/** how long one attachment's download may take */
const DOWNLOAD_TIMEOUT_MS = 30_000;

/** content scanning's attachment flags: explicit, gore, self-harm */
const SENSITIVE =
	AttachmentFlags.ContainsExplicitContent |
	AttachmentFlags.ContainsGoreContent |
	AttachmentFlags.ContainsSelfHarmContent;

const SPOILER = "SPOILER_";

/** The attachment, downloaded to be uploaded again; undefined if it's too large to copy. */
async function download(a: d.APIAttachment): Promise<Copied | undefined> {
	if (a.size > MAX_COPIED_BYTES) return undefined;
	const res = await fetch(a.url, {
		signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
	});
	if (!res.ok) throw new Error(`attachment download: HTTP ${res.status}`);
	const data = new Uint8Array(await res.arrayBuffer());
	// Discord's size is the file's; a body larger than it isn't that file
	if (data.byteLength > MAX_COPIED_BYTES) return undefined;
	const spoiler =
		a.filename.startsWith(SPOILER) ||
		((a.flags ?? 0) & AttachmentFlags.IsSpoiler) !== 0;
	return {
		name: a.filename.startsWith(SPOILER)
			? a.filename.slice(SPOILER.length)
			: a.filename,
		data,
		contentType: a.content_type,
		...(spoiler ? { spoiler } : {}),
	};
}

/** The text of a card (a components v2 message): its text parts, in order. */
function cardText(components: unknown): string {
	const out: string[] = [];
	const walk = (v: unknown): void => {
		if (Array.isArray(v)) return v.forEach(walk);
		if (!isRecord(v)) return;
		if (typeof v.content === "string") out.push(v.content);
		walk(v.components);
	};
	walk(components);
	return out.join("\n");
}

const leftOut = (t: Catalog, file: Plain | string): Text => {
	const name = plainOf(file);
	return t.tickets.transcripts.leftOut(
		code(name.startsWith(SPOILER) ? name.slice(SPOILER.length) : name),
	);
};

/** The copies of a message: its text, then its files in as few messages as fit. */
type Copy = { text: Text; embeds: Embed[]; files: Copied[] };

/** A file downloaded to copy: its bytes. */
type Copied = Upload & { data: Uint8Array };

/** The files in groups that fit a message: at most 10, and 10 MB together. */
function inGroups(files: Copied[]): Copied[][] {
	const groups: Copied[][] = [];
	let group: Copied[] = [];
	let bytes = 0;
	for (const f of files) {
		if (
			group.length &&
			(group.length === MAX_FILES ||
				bytes + f.data.byteLength > MAX_COPIED_BYTES)
		) {
			groups.push(group);
			group = [];
			bytes = 0;
		}
		group.push(f);
		bytes += f.data.byteLength;
	}
	return group.length ? [...groups, group] : groups;
}

/** What the copy of `msg` says and carries. */
async function copyOf(
	t: Catalog,
	msg: MessagePayload,
	label: Text,
): Promise<Copy> {
	const body =
		msg.content || (msg.components?.length ? cardText(msg.components) : "");
	const notes: Text[] = [];
	const files: Copied[] = [];
	for (const a of msg.attachments) {
		if ((a.flags ?? 0) & SENSITIVE) {
			notes.push(leftOut(t, a.filename));
			continue;
		}
		// a file that can't be downloaded is named: the text is still copied
		const file = await download(a).catch((e: unknown) => {
			log.warn("downloading a ticket's attachment failed", { err: e });
			return "failed" as const;
		});
		if (file === "failed")
			notes.push(t.tickets.transcripts.failed(code(a.filename)));
		else if (file) files.push(file);
		else
			notes.push(
				t.tickets.transcripts.tooLarge(
					code(a.filename),
					MAX_COPIED_BYTES / 1024 / 1024,
				),
			);
	}
	return {
		// the message's own markdown, as it is
		text: joinText(
			[label, ...(body ? [userMarkdown(body)] : []), ...notes],
			"\n",
		),
		embeds: msg.embeds.slice(0, MAX_EMBEDS).map(copyEmbed),
		files,
	};
}

/** Copies a message sent in a ticket into the transcripts channel (best effort). */
export async function transcribe(
	ctx: BackgroundCtx,
	msg: MessagePayload,
	transcriptsId: ChannelId,
	topic: string | undefined,
): Promise<void> {
	const target = ctx.guilds.channel(transcriptsId);
	// a channel of this server only, whatever the setting holds
	if (
		!target ||
		target.guildId !== msg.guild_id ||
		target.type !== ChannelType.GuildText
	)
		return;
	// each message is copied with its text (Message Content intent)
	ctx.count("message_content", "ticket_transcript");
	// the copies are the server's: in its words
	const t = ctx.guildT;
	const label = t.tickets.transcripts.label(
		whoseTicket(t, topicOwner(topic)),
		mention({ user: msg.author.id, ping: false }),
	);
	try {
		const copy = await copyOf(t, msg, label);
		const parts = splitText(copy.text, MAX_CONTENT);
		const groups = inGroups(copy.files);
		// the text, its last part with the embeds and the first files
		for (const [n, part] of parts.entries()) {
			const last = n === parts.length - 1;
			await send(ctx, transcriptsId, {
				text: part,
				embeds: last ? copy.embeds : [],
				files: last ? (groups[0] ?? []) : [],
			});
		}
		// files that didn't fit, under the same line
		for (const group of groups.slice(1))
			await send(ctx, transcriptsId, {
				text: label,
				embeds: [],
				files: group,
			});
	} catch (e) {
		// a transcripts channel the bot can't post in must not stop the staff ping
		log.warn("copying a message to the transcript failed", {
			err: e,
		});
	}
}

/** One copy; with files, watched for Discord marking them (they're then taken off). */
async function send(
	ctx: BackgroundCtx,
	channel: ChannelId,
	copy: Copy,
): Promise<void> {
	// the copy's text: the lines made above, and the ticket's own markdown
	const view = (text: Text): View => ({
		...message(text),
		...(copy.embeds.length ? { embeds: copy.embeds } : {}),
	});
	await ctx.discord.send(
		channel,
		{
			...view(copy.text),
			...(copy.files.length ? { files: copy.files } : {}),
		},
		copy.files.length
			? {
					ifMarked: (marked) =>
						view(
							joinText(
								[
									copy.text,
									...marked.map((name) =>
										leftOut(ctx.guildT, name),
									),
								],
								"\n",
							),
						),
				}
			: {},
	);
}
