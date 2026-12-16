// Pictures Discord marks as sensitive in the bot's own messages. A design's pictures are
// links to files posted in Discord (design/check.ts pictureLink), which the bot sends without
// looking at them. Discord scans a message's pictures: a picture by link gets
// `content_scan_metadata.flags` (explicit 1, gore 2, self-harm 4), an uploaded file its
// attachment flags (SENSITIVE), possibly only in a later Message Update. So each
// components v2 message the bot sends or edits with pictures is checked when Discord
// answers, and watched for a while after: a message with a marked picture is deleted. The
// watch is in memory (lost on restart).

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
	attachments?: { flags?: number }[];
};

/** whether each picture of the message is marked */
function pictures(m: Seen): boolean[] {
	return [
		...mediaMarks(m.components),
		...(m.attachments ?? []).map((a) => ((a.flags ?? 0) & SENSITIVE) !== 0),
	];
}

export class SensitivePictures {
	private watched = new Map<string, { channelId: string; until: number }>();

	constructor(
		private readonly remove: (
			channelId: string,
			messageId: string,
		) => Promise<void>,
		private readonly now: () => number = Date.now,
	) {}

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

	/** The message as Discord answered a send or an edit of the bot's. */
	async sent(channelId: string, m: Seen): Promise<void> {
		this.prune();
		if (!((m.flags ?? 0) & MessageFlags.IsComponentsV2)) return;
		const marks = pictures(m);
		if (!marks.length) return;
		if (marks.some(Boolean)) {
			this.watched.delete(m.id);
			return this.delete(channelId, m.id);
		}
		this.watched.set(m.id, { channelId, until: this.now() + WATCH_MS });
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
		await this.delete(m.channel_id, m.id);
	}

	private prune(): void {
		const now = this.now();
		for (const [id, w] of this.watched)
			if (w.until < now) this.watched.delete(id);
	}
}
