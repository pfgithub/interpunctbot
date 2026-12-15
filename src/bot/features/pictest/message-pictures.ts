// What a message holds, as report lines: its attachments' flags and signed links, and the
// pictures in its components v2 (loading state, size, content scan).

import {
	AttachmentFlags,
	UnfurledMediaItemContentScanMetadataFlags as ScanFlags,
	type APIAttachment,
} from "discord-api-types/v10";
import { signature } from "./links";

/** attachment flags; the content scan's in capitals */
const FLAG_NAMES: [number, string][] = [
	[AttachmentFlags.IsClip, "clip"],
	[AttachmentFlags.IsThumbnail, "thumbnail"],
	// IsRemix, deprecated in discord-api-types: old files still carry it
	[4, "remix"],
	[AttachmentFlags.IsSpoiler, "spoiler"],
	[AttachmentFlags.ContainsExplicitContent, "EXPLICIT"],
	[AttachmentFlags.IsAnimated, "animated"],
	[AttachmentFlags.ContainsGoreContent, "GORE"],
	[AttachmentFlags.ContainsSelfHarmContent, "SELF-HARM"],
];
/** content_scan_metadata flags (pictures by link) */
const SCAN_NAMES: [number, string][] = [
	[ScanFlags.IsExplicitContent, "EXPLICIT"],
	[ScanFlags.IsGoreContent, "GORE"],
	[ScanFlags.IsSelfHarmContent, "SELF-HARM"],
];
/** a media item's loading_state, by number */
const LOADING = ["unknown", "loading", "loaded", "NOT FOUND"];

/** A message's attachments and pictures, as the parts of it the picture tests show. */
type MessagePictures = {
	attachments?: APIAttachment[];
	components?: unknown;
};

export function flagNames(flags: number | undefined): string {
	if (flags === undefined) return "flags missing";
	if (flags === 0) return "flags 0 (none)";
	const names = FLAG_NAMES.filter(([bit]) => flags & bit).map(([, n]) => n);
	return `flags ${flags} (${names.join(", ")})`;
}

/** a picture's content_scan_metadata (pictures by link) */
function scanNames(scan: unknown): string {
	const f =
		scan && typeof scan === "object" && "flags" in scan
			? scan.flags
			: undefined;
	if (typeof f !== "number") return ", no scan result";
	if (f === 0) return ", scanned: fine";
	return `, scanned: ${SCAN_NAMES.filter(([bit]) => f & bit)
		.map(([, n]) => n)
		.join(", ")}`;
}

/** every media item in a components v2 message (galleries, thumbnails, files) */
function mediaItems(components: unknown): Record<string, unknown>[] {
	const out: Record<string, unknown>[] = [];
	const walk = (v: unknown): void => {
		if (Array.isArray(v)) return v.forEach(walk);
		if (!v || typeof v !== "object") return;
		const o = v as Record<string, unknown>;
		if (o.media && typeof o.media === "object")
			out.push(o.media as Record<string, unknown>);
		if (o.file && typeof o.file === "object")
			out.push(o.file as Record<string, unknown>);
		walk(o.components);
		walk(o.items);
		walk(o.accessory);
	};
	walk(components);
	return out;
}

/** one picture by link: its loading state, size, content scan and whether it has a proxy */
function describeMedia(media: Record<string, unknown>): string {
	const state =
		typeof media.loading_state === "number"
			? (LOADING[media.loading_state] ?? String(media.loading_state))
			: "no loading state";
	const size =
		typeof media.width === "number"
			? `, ${String(media.width)}×${String(media.height)}`
			: "";
	const flags = scanNames(media.content_scan_metadata);
	return `• picture <${String(media.url)}>: ${state}${size}${flags}, proxy ${media.proxy_url ? "yes" : "no"}`;
}

/** a line per attachment and per picture in the message */
export function describePictures(m: MessagePictures): string[] {
	const lines: string[] = [];
	for (const a of m.attachments ?? [])
		lines.push(
			`• attachment \`${a.filename}\`: ${flagNames(a.flags)}${a.ephemeral ? ", ephemeral" : ""}, ${signature(a.url)}`,
		);
	for (const media of mediaItems(m.components))
		lines.push(describeMedia(media));
	if (!lines.length) lines.push("• no attachments or pictures");
	return lines;
}
