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

import type {
	CallRoute,
	FakeDiscord,
	FakeRoute,
	RecordedCall,
} from "./fake-discord";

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
export function elementButton(customId: string): string {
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
export function wireSince(discord: FakeDiscord, mark: number): unknown[] {
	return discord
		.callsSince(mark, (c) => WIRE_ROUTES.has(c.route))
		.map((c: RecordedCall) => {
			const route = c.route
				.replace("/:interaction/:token/callback", " callback")
				.replace("/:app/:token/messages/@original", " @original")
				.replace("/:app/:token", " followup");
			const isNew =
				c.route === "POST /channels/:channel/messages" ||
				c.route === "POST /webhooks/:app/:token" ||
				c.body?.type === 4;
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
