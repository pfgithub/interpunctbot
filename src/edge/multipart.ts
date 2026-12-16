// The multipart/form-data bodies of the bot's messages with files: read part by part, so
// the policy (./policy.ts) checks the message in `payload_json`, and written out again under
// the edge's own boundary, so what was checked is all Discord reads.

import { randomBytes } from "node:crypto";
import { MIMEType, type MIMEParams } from "node:util";

/**
 * The parts of a message's multipart body, as @discordjs/rest writes them (undici's
 * FormData): the message as JSON, and its files. Discord also reads a message's fields
 * from plain form fields (`content`, `allowed_mentions`), which would pass the policy
 * unchecked, so any other part is refused.
 */
const PAYLOAD_PART = /^content-disposition: form-data; name="payload_json"$/i;
const FILE_PART =
	/^content-disposition: form-data; name="files\[\d+\]"; filename="[^"]*"$/i;

/**
 * A request's media type, with its parameters; undefined if it doesn't parse or names a
 * parameter twice (which one a server reads isn't ours to guess).
 */
export function mediaType(
	contentType: string,
): { essence: string; params: MIMEParams } | undefined {
	let mime: MIMEType;
	try {
		mime = new MIMEType(contentType);
	} catch {
		return undefined;
	}
	const names = [...contentType.matchAll(/;\s*([^=;\s]+)\s*=/g)].map((m) =>
		m[1]!.toLowerCase(),
	);
	if (new Set(names).size !== names.length) return undefined;
	return { essence: mime.essence, params: mime.params };
}

/** A multipart body's parts, read (readMultipart): the files byte for byte, and its message. */
export type Multipart = {
	/** each part's header lines (with the blank line after them) and content */
	parts: { headers: Buffer; content: Buffer; isPayload: boolean }[];
	/** the `payload_json` part's JSON; undefined if there is none (files only) */
	payload: unknown;
};

/**
 * Reads a multipart/form-data body with `boundary`: its file parts and its one
 * `payload_json` part. Undefined if the body can't be parsed, or has a part that is
 * neither (PAYLOAD_PART, FILE_PART), or two payloads.
 */
export function readMultipart(
	body: Buffer,
	boundary: string,
): Multipart | undefined {
	const delim = Buffer.from("--" + boundary);
	const spans: { start: number; end: number }[] = [];
	let pos = body.indexOf(delim);
	if (pos !== 0) return undefined;
	for (;;) {
		const after = pos + delim.length;
		if (body.subarray(after, after + 2).toString() === "--") break; // closing delimiter
		if (body.subarray(after, after + 2).toString() !== "\r\n")
			return undefined;
		const next = body.indexOf(
			Buffer.concat([Buffer.from("\r\n"), delim]),
			after,
		);
		if (next < 0) return undefined;
		spans.push({ start: after + 2, end: next }); // after the CRLF following the delimiter
		pos = next + 2;
	}
	const read: Multipart = { parts: [], payload: undefined };
	for (const p of spans) {
		const headerEnd = body.indexOf("\r\n\r\n", p.start);
		if (headerEnd < 0 || headerEnd > p.end) return undefined;
		const dispositions = body
			.subarray(p.start, headerEnd)
			.toString("utf8")
			.split("\r\n")
			.filter((line) => /^content-disposition:/i.test(line));
		if (dispositions.length !== 1) return undefined;
		// one disposition, checked above
		const disposition = dispositions[0]!;
		const part = {
			headers: body.subarray(p.start, headerEnd + 4),
			content: body.subarray(headerEnd + 4, p.end),
			isPayload: !FILE_PART.test(disposition),
		};
		if (part.isPayload) {
			if (!PAYLOAD_PART.test(disposition)) return undefined;
			if (read.parts.some((x) => x.isPayload)) return undefined;
			try {
				read.payload = JSON.parse(part.content.toString("utf8"));
			} catch {
				return undefined;
			}
		}
		read.parts.push(part);
	}
	return read;
}

/**
 * Writes a read multipart body out again under a boundary of the edge's own, with
 * `payload` as its `payload_json`. What the edge checked is then all Discord can read,
 * whatever else the bot's Content-Type or body said (another boundary, a preamble or an
 * epilogue). Undefined if the boundary happens to be in the content.
 */
export function writeMultipart(
	read: Multipart,
	payload: unknown,
	boundary = "interpunct-edge-" + randomBytes(16).toString("hex"),
): { body: Buffer; contentType: string } | undefined {
	const delim = Buffer.from("--" + boundary);
	const out: Buffer[] = [];
	for (const part of read.parts) {
		const content = part.isPayload
			? Buffer.from(JSON.stringify(payload), "utf8")
			: part.content;
		if (part.headers.includes(delim) || content.includes(delim))
			return undefined;
		out.push(delim, Buffer.from("\r\n"), part.headers, content);
		out.push(Buffer.from("\r\n"));
	}
	out.push(delim, Buffer.from("--\r\n"));
	return {
		body: Buffer.concat(out),
		contentType: `multipart/form-data; boundary=${boundary}`,
	};
}
