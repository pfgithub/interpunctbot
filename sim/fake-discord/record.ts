// Recording what the bot sends, for the string review (plans/string-review.md): with
// STRINGS_RECORD_DIR set, every message, edit, interaction answer, modal, command
// registration, channel name and topic, audit log reason and status the bot sends a fake
// Discord is appended, with the names of the users, channels and roles it mentions, to
// <dir>/<pid>.jsonl, in order, with what the test's users did between (their messages,
// commands, presses, joins), so the review can show what each answers. The bot, with the same setting,
// writes the trees of the texts in it beside (src/transport/text-trees.ts) and names them
// in a header, recorded here. `npm run strings:record` runs the scenario tests that way;
// scripts/strings/contexts.mts reads the files.

import fs from "node:fs";
import path from "node:path";
import type { FakeDiscord } from "../fake-discord.ts";
import type { RecordedCall } from "./protocol.ts";

/** One thing the bot sent, or (`kind`) a user did or the bot's status, as recorded. */
export type Sent = {
	/**
	 * `user`: a gateway event of a test's user (`route` its type, `body` its data);
	 * `presence`: the bot's status (`body` the presence it sent); else something the bot
	 * sent by REST
	 */
	kind?: "user" | "presence";
	/** the channel it is in, where it has one */
	channel?: string;
	/** the audit log reason it was sent with (X-Audit-Log-Reason) */
	reason?: string;
	/** the test that made the bot send it ("tickets.test.ts > opens a ticket") */
	label: string;
	route: string;
	/** what the bot sent */
	body: unknown;
	/**
	 * a message sent or edited, as it is after: the fake's stored message with what the bot
	 * sent for it, edits over the parts they don't change
	 */
	message?: Record<string, unknown>;
	/**
	 * the trees of its texts, by the ids the bot wrote them under: for a message, those of
	 * each send and edit of it in order, with the fields each sent (`keys`), whose trees
	 * replace the ones before
	 */
	trees?: { id: string; keys: string[] }[];
	/** what the ids in it name */
	names: Record<string, { kind: string; name: string }>;
};

/** The routes the bot sends what a user sees with (a channel's name and topic too). */
const SENDS =
	/^(?:(?:POST|PATCH) \/channels\/:channel\/messages(?:\/:message)?|POST \/guilds\/:guild\/channels|PATCH \/channels\/:channel|POST \/interactions\/:interaction\/:token\/callback|(?:POST|PATCH) \/webhooks\/.*|(?:POST|PATCH|PUT) \/applications\/:app\/(?:guilds\/:guild\/)?commands.*)$/;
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

/** each message sent so far as recorded, by id, to apply edits to */
const messages = new Map<string, Record<string, unknown>>();
/** each message's trees so far (Sent.trees), by id */
const messageTrees = new Map<string, NonNullable<Sent["trees"]>>();

const isObj = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v != null && !Array.isArray(v);

/**
 * Record `call` if it sends something a user sees and recording is on. `sent` is its body as
 * the bot sent it; `response` what the fake answered; `treesId` the id the bot wrote its
 * texts' trees under.
 */
export function recordSent(
	fake: FakeDiscord,
	call: RecordedCall,
	sent: unknown,
	response: unknown,
	treesId: string | undefined,
): void {
	const out = recordFile();
	if (
		!out ||
		call.status >= 400 ||
		!(SENDS.test(call.route) || call.auditLogReason)
	)
		return;
	let message: Record<string, unknown> | undefined;
	const layer = treesId
		? [{ id: treesId, keys: isObj(sent) ? Object.keys(sent) : [] }]
		: [];
	let trees = layer;
	if (
		isObj(response) &&
		typeof response.id === "string" &&
		"content" in response &&
		isObj(sent)
	) {
		message = { ...(messages.get(response.id) ?? response), ...sent };
		messages.set(response.id, message);
		trees = [...(messageTrees.get(response.id) ?? []), ...layer];
		messageTrees.set(response.id, trees);
	}
	const names = namesIn(fake, [sent, response]);
	const interaction =
		call.params.interaction ?? call.params.token?.replace(/^itoken-/, "");
	const channel =
		call.params.channel ??
		(interaction ? fake.interactionChannelId(interaction) : undefined) ??
		(isObj(response) &&
		typeof response.id === "string" &&
		call.route.startsWith("POST /guilds")
			? response.id
			: undefined);
	const record: Sent = {
		label: fake.recordLabel,
		route: call.route,
		body: sent,
		...(channel ? { channel } : {}),
		...(call.auditLogReason ? { reason: call.auditLogReason } : {}),
		...(message ? { message } : {}),
		...(trees.length ? { trees } : {}),
		names,
	};
	fs.appendFileSync(out, JSON.stringify(record) + "\n");
}

/** The names of the ids in `v` the fake knows. */
function namesIn(fake: FakeDiscord, v: unknown): Sent["names"] {
	const names: Sent["names"] = {};
	for (const id of JSON.stringify(v).match(ID) ?? []) {
		const n = fake.names.get(id);
		if (n) names[id] = { kind: n.kind, name: n.name };
	}
	return names;
}

/** Gateway events of what a test's users do: what the bot's answers answer. */
const USER_EVENTS = new Set([
	"MESSAGE_CREATE",
	"INTERACTION_CREATE",
	"MESSAGE_REACTION_ADD",
	"MESSAGE_REACTION_REMOVE",
	"GUILD_MEMBER_ADD",
	"GUILD_MEMBER_REMOVE",
]);

/** Record gateway event `t` if a test's user did it and recording is on. */
export function recordEvent(fake: FakeDiscord, t: string, d: unknown): void {
	const out = recordFile();
	if (!out || !USER_EVENTS.has(t) || !isObj(d)) return;
	const author = isObj(d.author) ? d.author : undefined;
	if (t === "MESSAGE_CREATE" && (author?.bot || d.webhook_id)) return;
	const record: Sent = {
		kind: "user",
		label: fake.recordLabel,
		route: t,
		body: d,
		...(typeof d.channel_id === "string" ? { channel: d.channel_id } : {}),
		names: namesIn(fake, d),
	};
	fs.appendFileSync(out, JSON.stringify(record) + "\n");
}

/**
 * The id the bot writes a status's trees under: a status goes over the gateway, where no
 * header can name them, so they are named by its text (src/transport/text-trees.ts).
 */
function presenceTreesId(name: string): string {
	return `presence:${name}`;
}

/** Record the bot's status `d` (a presence update's data) if recording is on. */
export function recordPresence(fake: FakeDiscord, d: unknown): void {
	const out = recordFile();
	if (!out || !isObj(d) || !Array.isArray(d.activities)) return;
	const name = (d.activities[0] as { name?: unknown } | undefined)?.name;
	if (typeof name !== "string") return;
	const record: Sent = {
		kind: "presence",
		label: fake.recordLabel,
		route: "PRESENCE",
		body: d,
		trees: [{ id: presenceTreesId(name), keys: [] }],
		names: {},
	};
	fs.appendFileSync(out, JSON.stringify(record) + "\n");
}
