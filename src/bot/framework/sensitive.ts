// Pictures Discord marks as sensitive in the bot's own messages. A design's pictures are
// links to files posted in Discord (design/check.ts pictureLink), which the bot sends without
// looking at them. Discord scans a message's pictures: a picture by link gets
// `content_scan_metadata.flags` (explicit 1, gore 2, self-harm 4), an uploaded file its
// attachment flags (SENSITIVE), possibly only in a later Message Update. So each
// components v2 message the bot sends or edits with pictures is checked when Discord
// answers, and watched for a while after: a message with a marked picture is deleted. The
// watch is in memory (lost on restart).
//
// A message sent with `ifMarked` (a ticket transcript's copy of a member's files) is checked
// and watched the same way, layout or not, and when Discord marks one of its uploaded files
// it is edited instead: the marked files are taken off, the others stay, and its text says
// what was left out.

import {
	AttachmentFlags,
	MessageFlags,
	RESTJSONErrorCodes,
	UnfurledMediaItemContentScanMetadataFlags as Scan,
} from "discord-api-types/v10";
import { isRecord } from "../../lib/is-record";
import { discordErrorCode } from "../../lib/discord-errors";
import { logger } from "../../observability/log";
import { MINUTE } from "../../lib/time-units";
import type { View } from "./view";
import type { Catalog } from "./i18n";
import { userPlain, Plain } from "./i18n";

const log = logger("sensitive pictures");

/** how long a sent message is watched for Message Updates */
export const WATCH_MS = 15 * MINUTE;

/** an uploaded file's attachment flags: explicit, gore, self-harm */
const SENSITIVE =
	AttachmentFlags.ContainsExplicitContent |
	AttachmentFlags.ContainsGoreContent |
	AttachmentFlags.ContainsSelfHarmContent;
/** content_scan_metadata.flags: explicit, gore, self-harm */
const SCANNED =
	Scan.IsExplicitContent | Scan.IsGoreContent | Scan.IsSelfHarmContent;

/** whether each picture in the components (galleries, thumbnails, files) is marked */
function mediaMarks(components: unknown): boolean[] {
	const out: boolean[] = [];
	const walk = (v: unknown): void => {
		if (Array.isArray(v)) return v.forEach(walk);
		if (!isRecord(v)) return;
		for (const m of [v.media, v.file]) {
			if (!isRecord(m)) continue;
			const meta = m.content_scan_metadata;
			const scan = isRecord(meta) ? meta.flags : undefined;
			out.push(typeof scan === "number" && (scan & SCANNED) !== 0);
		}
		walk(v.components);
		walk(v.items);
		walk(v.accessory);
	};
	walk(components);
	return out;
}

type Seen = {
	id: string;
	flags?: number;
	components?: unknown;
	attachments?: { id?: string; filename?: string; flags?: number }[];
};

const isMarkedFile = (a: { flags?: number }) =>
	((a.flags ?? 0) & SENSITIVE) !== 0;

/** whether each picture of the message is marked */
function pictures(m: Seen): boolean[] {
	return [
		...mediaMarks(m.components),
		...(m.attachments ?? []).map(isMarkedFile),
	];
}

/**
 * What a message becomes when Discord marks some of its uploaded files, given their names:
 * its new text (and embeds); the files that aren't marked stay on it.
 */
export type IfMarked = (markedFiles: readonly Plain[]) => View;

/** Edits a message to `view`, keeping only the attachments `keep` (their ids). */
type Replace = (
	channelId: string,
	messageId: string,
	view: View,
	keep: readonly string[],
) => Promise<void>;

type Watched = { channelId: string; until: number; ifMarked?: IfMarked };

export class SensitivePictures {
	private watched = new Map<string, Watched>();

	constructor(
		/** the catalog of the words the bot puts in (a file's name Discord didn't give) */
		private readonly t: Catalog,
		private readonly remove: (
			channelId: string,
			messageId: string,
		) => Promise<void>,
		private readonly now: () => number = Date.now,
		private readonly replace?: Replace,
	) {}

	/**
	 * A marked message: edited by `ifMarked` when only its uploaded files are marked (and
	 * it can be edited), else deleted.
	 */
	private async marked(
		channelId: string,
		m: Seen,
		ifMarked: IfMarked | undefined,
	): Promise<void> {
		const files = m.attachments ?? [];
		if (
			!ifMarked ||
			!this.replace ||
			mediaMarks(m.components).some(Boolean)
		)
			return this.delete(channelId, m.id);
		log.warn("taking off files Discord marked as sensitive", {
			channel: channelId,
			message: m.id,
		});
		try {
			await this.replace(
				channelId,
				m.id,
				ifMarked(
					files
						.filter(isMarkedFile)
						.map((a) =>
							a.filename === undefined
								? this.t.framework.unnamedFile
								: userPlain(a.filename),
						),
				),
				files.flatMap((a) =>
					!isMarkedFile(a) && a.id !== undefined ? [a.id] : [],
				),
			);
		} catch (e) {
			if (discordErrorCode(e) !== RESTJSONErrorCodes.UnknownMessage)
				throw e;
		}
	}

	/** Deletes a marked message, logged; one already gone is fine. */
	private async delete(channelId: string, messageId: string): Promise<void> {
		log.warn("deleting a message Discord marked as sensitive", {
			channel: channelId,
			message: messageId,
		});
		try {
			await this.remove(channelId, messageId);
		} catch (e) {
			if (discordErrorCode(e) !== RESTJSONErrorCodes.UnknownMessage)
				throw e;
		}
	}

	/**
	 * The message as Discord answered a send or an edit of the bot's; `ifMarked`: what it
	 * becomes when its files are marked, in place of being deleted (checked even when it
	 * isn't a layout).
	 */
	async sent(channelId: string, m: Seen, ifMarked?: IfMarked): Promise<void> {
		this.prune();
		if (!ifMarked && !((m.flags ?? 0) & MessageFlags.IsComponentsV2))
			return;
		const marks = pictures(m);
		if (!marks.length) return;
		if (marks.some(Boolean)) {
			this.watched.delete(m.id);
			return this.marked(channelId, m, ifMarked);
		}
		this.watched.set(m.id, {
			channelId,
			until: this.now() + WATCH_MS,
			...(ifMarked ? { ifMarked } : {}),
		});
	}

	/** A Message Update event: a watched message whose picture is now marked goes. */
	async updated(m: Seen & { channel_id: string }): Promise<void> {
		const w = this.watched.get(m.id);
		if (!w) return;
		if (w.until < this.now()) {
			this.watched.delete(m.id);
			return;
		}
		if (!pictures(m).some(Boolean)) return;
		this.watched.delete(m.id);
		await this.marked(m.channel_id, m, w.ifMarked);
	}

	private prune(): void {
		const now = this.now();
		for (const [id, w] of this.watched)
			if (w.until < now) this.watched.delete(id);
	}
}
