// Recording what the bot sends, for the string review (plans/string-review.md): with
// STRINGS_RECORD_DIR set, every message, edit, interaction answer, modal and command
// registration the bot sends a fake Discord is appended, with the names of the users,
// channels and roles it mentions, to <dir>/<pid>.jsonl. `npm run strings:record` runs the
// scenario tests that way, against the bot built with its strings marked
// (sim/string-marks.ts); scripts/strings/contexts.mts reads the files.

import fs from "node:fs";
import path from "node:path";
import type { FakeDiscord } from "../fake-discord.ts";
import type { RecordedCall } from "./protocol.ts";

/** One thing the bot sent, as recorded. */
export type Sent = {
	/** the test that made the bot send it ("tickets.test.ts > opens a ticket") */
	label: string;
	route: string;
	/** what the bot sent, with its strings' marks */
	body: unknown;
	/**
	 * a message sent or edited, as it is after: the fake's stored message (without marks)
	 * with what the bot sent for it (with them), edits over the parts they don't change
	 */
	message?: Record<string, unknown>;
	/** what the ids in it name */
	names: Record<string, { kind: string; name: string }>;
};

/** The routes the bot sends what a user sees with. */
const SENDS =
	/^(?:(?:POST|PATCH) \/channels\/:channel\/messages(?:\/:message)?|POST \/interactions\/:interaction\/:token\/callback|(?:POST|PATCH) \/webhooks\/.*|(?:POST|PATCH|PUT) \/applications\/:app\/(?:guilds\/:guild\/)?commands.*)$/;
const ID = /\b\d{15,21}\b/g;

/** the file to record to (undefined: recording is off), once looked up */
let file: { path: string | undefined } | undefined;

function recordFile(): string | undefined {
	if (file) return file.path;
	const dir = process.env.STRINGS_RECORD_DIR;
	file = { path: dir ? path.join(dir, `${process.pid}.jsonl`) : undefined };
	if (dir) fs.mkdirSync(dir, { recursive: true });
	return file.path;
}

/** each message sent so far as recorded (with marks), by id, to apply edits to */
const messages = new Map<string, Record<string, unknown>>();

const isObj = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v != null && !Array.isArray(v);

/**
 * Record `call` if it sends something a user sees and recording is on. `sent` is its body as
 * the bot sent it (with marks); `response` what the fake answered.
 */
export function recordSent(
	fake: FakeDiscord,
	call: RecordedCall,
	sent: unknown,
	response: unknown,
): void {
	const out = recordFile();
	if (!out || call.status >= 400 || !SENDS.test(call.route)) return;
	let message: Record<string, unknown> | undefined;
	if (
		isObj(response) &&
		typeof response.id === "string" &&
		"content" in response &&
		isObj(sent)
	) {
		message = { ...(messages.get(response.id) ?? response), ...sent };
		messages.set(response.id, message);
	}
	const json = JSON.stringify([sent, response]);
	const names: Sent["names"] = {};
	for (const id of json.match(ID) ?? []) {
		const n = fake.names.get(id);
		if (n) names[id] = { kind: n.kind, name: n.name };
	}
	const record: Sent = {
		label: fake.recordLabel,
		route: call.route,
		body: sent,
		...(message ? { message } : {}),
		names,
	};
	fs.appendFileSync(out, JSON.stringify(record) + "\n");
}
