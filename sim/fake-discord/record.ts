// Recording what the bot sends, for the string review (plans/string-review.md): with
// STRINGS_RECORD_DIR set, every message, edit, interaction answer, modal and command
// registration the bot sends a fake Discord is appended, with the names of the users,
// channels and roles it mentions, to <dir>/<pid>.jsonl. `npm run strings:record` runs the
// scenario tests that way; scripts/strings/contexts.mts reads the files.

import fs from "node:fs";
import path from "node:path";
import type { FakeDiscord } from "../fake-discord.ts";
import type { RecordedCall } from "./protocol.ts";

/** One thing the bot sent, as recorded. */
export type Sent = {
	/** the test that made the bot send it ("tickets.test.ts > opens a ticket") */
	label: string;
	route: string;
	body: unknown;
	/** the message as stored after a create or an edit, where the route answers with it */
	response: unknown;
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

/** Record `call` if it sends something a user sees and recording is on. */
export function recordSent(
	fake: FakeDiscord,
	call: RecordedCall,
	response: unknown,
): void {
	const out = recordFile();
	if (!out || call.status >= 400 || !SENDS.test(call.route)) return;
	const json = JSON.stringify([call.body, response]);
	const names: Sent["names"] = {};
	for (const id of json.match(ID) ?? []) {
		const n = fake.names.get(id);
		if (n) names[id] = { kind: n.kind, name: n.name };
	}
	const sent: Sent = {
		label: fake.recordLabel,
		route: call.route,
		body: call.body,
		response,
		names,
	};
	fs.appendFileSync(out, JSON.stringify(sent) + "\n");
}
