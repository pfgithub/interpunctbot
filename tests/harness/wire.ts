// What the bot sends Discord, as normalised JSON, for wire snapshots: tests that record a
// whole flow before a port, so the port can be checked against them.
//
// Normalised so that only what Discord would show differently counts:
// - snowflakes are redacted (by the caller's fake: `t.discord.redact`);
// - an element's custom_id becomes `<kind>:<stage>:<name>`, whether it is an old
//   `GAME|…` id or a framework element's `E|…` id (the stage and the name are what a press
//   reads); other custom_ids lose their `#n#` position prefix;
// - empty `users`/`roles` allow-lists, `flags: 0`, `tts: false`, `enforce_nonce: false` and
//   a new message's empty `components` are dropped (Discord reads them as absent).

import {
	ButtonStyle,
	ComponentType,
	InteractionResponseType,
} from "discord-api-types/v10";
import type {
	CallRoute,
	FakeDiscord,
	FakeRoute,
	RecordedCall,
} from "../../sim/fake-discord";
import { afterAll, beforeAll, expect } from "vitest";

const WIRE_ROUTES: ReadonlySet<CallRoute> = new Set<FakeRoute>([
	"POST /channels/:channel/messages",
	"PATCH /channels/:channel/messages/:message",
	"POST /interactions/:interaction/:token/callback",
	"PATCH /webhooks/:app/:token/messages/@original",
	"DELETE /webhooks/:app/:token/messages/@original",
	"POST /webhooks/:app/:token",
	"PUT /channels/:channel/messages/:message/reactions/:emoji/@me",
]);

/** `#n#GAME|<id>|<kind>|<stage>|<name>` or `#n#E|<kind>|<id>|<stage>|<name>` → kind:stage:name */
function elementButton(customId: string): string {
	const id = customId.replace(/^#.+?#/, "");
	const old = /^GAME\|\w+\|(\w+)\|(\d+)\|(.*)$/.exec(id);
	if (old) return `${old[1]}:${old[2]}:${old[3]}`;
	const el = /^E\|(\w+)\|\w+\|(\d+)\|(.*)$/.exec(id);
	if (el) return `${el[1]}:${el[2]}:${el[3]}`;
	return id;
}

function normalise(value: unknown, isNew: boolean): unknown {
	if (Array.isArray(value)) return value.map((v) => normalise(v, false));
	if (!value || typeof value !== "object") return value;
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(value)) {
		if (k === "custom_id" && typeof v === "string") {
			out[k] = elementButton(v);
			continue;
		}
		if (k === "flags" && v === 0) continue;
		if ((k === "tts" || k === "enforce_nonce") && v === false) continue;
		if (k === "components" && isNew && Array.isArray(v) && !v.length)
			continue;
		if ((k === "users" || k === "roles") && Array.isArray(v) && !v.length)
			continue;
		if (k === "_files") {
			out.files = (v as { filename: string }[]).map((f) => f.filename);
			continue;
		}
		out[k] = normalise(v, false);
	}
	return out;
}

/** Everything sent on WIRE_ROUTES since `mark`, normalised and redacted. */
export function wireSince(
	discord: FakeDiscord,
	mark: number,
	/** only calls to this channel (and interaction answers): bots are shared between files */
	channel?: string,
): unknown[] {
	return discord
		.callsSince(
			mark,
			(c) =>
				WIRE_ROUTES.has(c.route) &&
				(channel === undefined ||
					c.params.channel === undefined ||
					c.params.channel === channel),
		)
		.map((c: RecordedCall) => {
			const route = c.route
				.replace("/:interaction/:token/callback", " callback")
				.replace("/:app/:token/messages/@original", " @original")
				.replace("/:app/:token", " followup");
			const isNew =
				c.route === "POST /channels/:channel/messages" ||
				c.route === "POST /webhooks/:app/:token" ||
				c.body?.type ===
					InteractionResponseType.ChannelMessageWithSource;
			const body =
				c.body && "type" in c.body
					? {
							type: c.body.type,
							data: normalise(c.body.data, isNew),
						}
					: normalise(c.body, isNew);
			return discord.redact(
				c.route.includes("reactions")
					? {
							route,
							// every reactions route has an :emoji param
							emoji: decodeURIComponent(c.params.emoji!),
						}
					: { route, body },
			);
		});
}

// ---------------------------------------------------------------- compact rendering

/**
 * Any JSON value as indented text for a snapshot, one line per object, keeping every key:
 * scalars and short values sit on their object's line as `key=<JSON>`; longer arrays and
 * objects are indented blocks under `key:`. Message components (in a `components` array or an
 * `accessory`) are named by their type, a button's style by its name, and a `components`
 * array needs no `key:` line. Nothing is dropped, so a snapshot shows the same as the JSON.
 */
export function compactJson(value: unknown): string {
	return lines(value, 0, "", false).join("\n") + "\n";
}

const INLINE_MAX = 80;
const LINE_MAX = 120;
const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v != null && !Array.isArray(v);
/** A value that fits on its parent's line: a scalar, or a short value without objects in arrays. */
function inline(v: unknown): boolean {
	if (!Array.isArray(v) && !isObject(v)) return true;
	const json = JSON.stringify(v);
	return (
		json.length <= INLINE_MAX &&
		!json.includes("[{") &&
		!(isObject(v) && Object.values(v).some((x) => !inline(x)))
	);
}

const componentName = (v: Record<string, unknown>): string | undefined =>
	typeof v.type === "number" ? ComponentType[v.type] : undefined;

function lines(
	v: unknown,
	depth: number,
	head: string,
	component: boolean,
): string[] {
	const pad = "  ".repeat(depth);
	if (Array.isArray(v)) return arrayLines(v, depth, head, component);
	if (!isObject(v)) return [pad + head + JSON.stringify(v)];
	const name = component ? componentName(v) : undefined;
	const { words, blocks } = wordsAndBlocks(v, name);
	// a component stays on one line; another object's long line becomes one line per key
	const long = !name && words.join(" ").length > LINE_MAX;
	const out = !long
		? [(pad + head + words.join(" ")).trimEnd()]
		: head
			? [(pad + head).trimEnd(), ...words.map((w) => pad + "  " + w)]
			: words.map((w) => pad + w);
	for (const [k, x] of blocks) {
		if (k === "components" && Array.isArray(x))
			for (const c of x) out.push(...lines(c, depth + 1, "", true));
		else out.push(...lines(x, depth + 1, `${k}: `, k === "accessory"));
	}
	return out;
}

/** A list: on one line when it's short, else an item per line under its key. */
function arrayLines(
	v: unknown[],
	depth: number,
	head: string,
	component: boolean,
): string[] {
	const pad = "  ".repeat(depth);
	if (inline(v)) return [pad + head + JSON.stringify(v)];
	const at = head ? depth + 1 : depth;
	const items = v.flatMap((x) => lines(x, at, "- ", component));
	return head ? [pad + head.trimEnd(), ...items] : items;
}

/**
 * An object's keys: `key=value` words for what fits on a line (a component's name first,
 * a button's style by name), and the rest as blocks below it.
 */
function wordsAndBlocks(
	v: Record<string, unknown>,
	name: string | undefined,
): { words: string[]; blocks: [string, unknown][] } {
	const words: string[] = name ? [name] : [];
	const blocks: [string, unknown][] = [];
	for (const [k, x] of Object.entries(v)) {
		if (name && k === "type") continue;
		if (name === "Button" && k === "style" && typeof x === "number") {
			words.push(`style=${ButtonStyle[x] ?? x}`);
			continue;
		}
		if (inline(x) && !(k === "components" && Array.isArray(x) && x.length))
			words.push(`${k}=${JSON.stringify(x)}`);
		else blocks.push([k, x]);
	}
	if (!words.length && !blocks.length) words.push("{}");
	return { words, blocks };
}

/** Whether the running file snapshots everything as compactJson (useCompactSnapshots). */
let compact = false;
// once per worker: its files share the serializers, so each file turns it on for itself
expect.addSnapshotSerializer({
	test: (): boolean => compact,
	serialize: (value: unknown): string => compactJson(value).trimEnd(),
});

/** For a whole test file of wire snapshots: every snapshot of the file as compactJson. */
export function useCompactSnapshots(): void {
	beforeAll(() => {
		compact = true;
	});
	afterAll(() => {
		compact = false;
	});
}
