// Unit tests for the edge's REST policy (src/edge/policy.ts) and its multipart rewrite.
// The end-to-end checks (a misbehaving bot against the real edge + fake Discord) are in
// tests/scenarios/edge.test.ts.

import { describe, expect, it } from "vitest";
import { Policy, type MessageVerdict } from "../../../src/edge/policy";
import { normalizePath } from "../../../src/edge/request-url";
import {
	mediaType,
	readMultipart,
	writeMultipart,
} from "../../../src/edge/multipart";

describe("normalizePath", () => {
	it("strips the API prefix and version and unescapes @", () => {
		expect(normalizePath("/api/v10/channels/1/messages")).toBe(
			"/channels/1/messages",
		);
		expect(
			normalizePath("/api/v10/webhooks/1/tok/messages/%40original"),
		).toBe("/webhooks/1/tok/messages/@original");
		expect(
			normalizePath(
				"/api/v10/channels/1/messages/2/reactions/%E2%9C%85/%40me",
			),
		).toBe("/channels/1/messages/2/reactions/%E2%9C%85/@me");
	});
	it("rejects paths that could mean another route to Discord", () => {
		expect(
			normalizePath("/api/v10/channels/1/../../users/@me"),
		).toBeUndefined();
		expect(normalizePath("/api/v10/channels/1/%2e%2e/x")).toBeUndefined();
		expect(
			normalizePath("/api/v10/channels/1%2F..%2Fusers/messages"),
		).toBeUndefined();
		expect(normalizePath("/api/v10/channels//messages")).toBeUndefined();
		expect(normalizePath("/api/v10/channels/%zz/messages")).toBeUndefined();
		// characters outside RFC 3986's path: an HTTP client may cut the path there
		// ("#": DELETE …/members/2#/roles/3 would reach Discord as a kick) or rewrite it
		for (const bad of [
			"/api/v10/guilds/1/members/2#/roles/3",
			"/api/v10/channels/1/messages /x",
			"/api/v10/channels/1\\messages",
			"/api/v10/channels/1/messages/é",
			"/api/v10/channels/1/[messages]",
		])
			expect(normalizePath(bad), bad).toBeUndefined();
	});
});

describe("routes", () => {
	const p = new Policy();
	it("allows what the bot uses", () => {
		expect(p.match("POST", "/channels/1/messages")?.info.message).toBe(
			"body",
		);
		expect(
			p.match("PUT", "/channels/1/messages/2/reactions/%E2%9C%85/@me"),
		).toBeDefined();
		expect(
			p.match("POST", "/interactions/1/tok/callback")?.info.noAuth,
		).toBe(true);
		expect(p.match("GET", "/guilds/1/roles/member-counts")).toBeDefined();
		// tokens, reaction emojis and @original aren't ids
		expect(
			p.match("PATCH", "/webhooks/1/a-token/messages/@original"),
		).toBeDefined();
		expect(
			p.match("DELETE", "/channels/1/messages/2/reactions/name:3/4"),
		).toBeDefined();
		expect(
			p.match("PATCH", "/webhooks/1/tok/messages/@other"),
		).toBeUndefined();
		expect(p.match("PATCH", "/guilds/1/emojis/name")).toBeUndefined();
		expect(p.match("PATCH", "/guilds/1/emojis/2")).toBeDefined();
	});
	it("refuses everything else", () => {
		for (const [method, path] of [
			["PATCH", "/users/@me"],
			["DELETE", "/guilds/1"],
			["PATCH", "/guilds/1"],
			["POST", "/guilds/1/roles"],
			["PATCH", "/guilds/1/roles/2"],
			["DELETE", "/users/@me/guilds/1"],
			["POST", "/channels/1/webhooks"],
			["PATCH", "/applications/@me"],
			["GET", "/channels/1/messages/2/../../.."],
			["DELETE", "/guilds/1/members/2"],
			// roles are given one at a time (PUT/DELETE .../roles/:role)
			["PATCH", "/guilds/1/members/2"],
			// the edge reads it itself; bot processes get shards from the edge's hello
			["GET", "/gateway/bot"],
			["POST", "/channels/1/invites"],
			// routes no code calls: pins, overwrites one by one, guild commands, …
			["GET", "/users/@me"],
			["GET", "/oauth2/applications/@me"],
			["PATCH", "/applications/1/commands/2"],
			["POST", "/applications/1/guilds/2/commands"],
			["PUT", "/channels/1/pins/2"],
			["PUT", "/channels/1/messages/pins/2"],
			["PUT", "/channels/1/permissions/2"],
			["DELETE", "/channels/1/permissions/2"],
			["DELETE", "/channels/1/messages/2/reactions/%E2%9C%85"],
			["GET", "/webhooks/1/tok/messages/2"],
		] as [string, string][])
			expect(p.match(method, path), `${method} ${path}`).toBeUndefined();
	});
});

/** A verdict without the body it gives (checked apart, as `body`). */
const verdictOf = (v: MessageVerdict) =>
	v.ok ? { ok: v.ok, pingsDropped: v.pingsDropped } : v;

describe("mentions", () => {
	/** A message's verdict, and the body it sends (the one given, unchanged, if refused) */
	const msg = (body: unknown, p = new Policy()) => {
		const m = p.match("POST", "/channels/1/messages")!;
		const before = structuredClone(body);
		const v = p.checkMessage(m, body);
		// the body given isn't changed
		expect(body).toEqual(before);
		return { r: verdictOf(v), body: v.ok ? v.body : body };
	};
	it("turns pings off when the bot didn't say", () => {
		const { r, body } = msg({ content: "@everyone hi" });
		expect(r).toEqual({ ok: true, pingsDropped: false });
		expect(body).toEqual({
			content: "@everyone hi",
			allowed_mentions: { parse: [] },
		});
	});
	it("keeps what the bot asked for", () => {
		const am = { parse: ["everyone"], users: ["5"], roles: ["7"] };
		const { r, body } = msg({
			content: "@everyone <@&7>",
			allowed_mentions: am,
		});
		expect(r).toEqual({ ok: true, pingsDropped: false });
		expect((body as any).allowed_mentions).toEqual(am);
	});
	it("refuses role ids that aren't strings, which the cap wouldn't see", () => {
		const p = new Policy();
		const send = p.match("POST", "/channels/1/messages")!;
		expect(
			verdictOf(
				p.checkMessage(send, {
					content: "<@&2>",
					allowed_mentions: { roles: [2] },
				}),
			),
		).toEqual({ ok: false, reason: "bad allowed_mentions.roles" });
	});
	it("refuses parse: roles and malformed allowed_mentions", () => {
		for (const allowed_mentions of [
			{ parse: ["roles"] },
			{ parse: ["all"] },
			"everyone",
			{ roles: "7" },
		])
			expect(
				msg({ content: "x", allowed_mentions }).r.ok,
				JSON.stringify(allowed_mentions),
			).toBe(false);
	});
	it("drops the ping past the per-channel cap, but sends the message", () => {
		const p = new Policy({ mentionCap: 2 });
		const send = () =>
			msg(
				{ content: "@here", allowed_mentions: { parse: ["everyone"] } },
				p,
			);
		expect(send().r).toEqual({ ok: true, pingsDropped: false });
		expect(send().r).toEqual({ ok: true, pingsDropped: false });
		const third = send();
		expect(third.r).toEqual({ ok: true, pingsDropped: true });
		expect((third.body as any).allowed_mentions).toEqual({
			parse: [],
			roles: [],
		});
		// messages that don't ping aren't counted or changed
		expect(
			msg(
				{
					content: "no ping",
					allowed_mentions: { parse: ["everyone"] },
				},
				p,
			).r,
		).toEqual({ ok: true, pingsDropped: false });
	});
	it("counts the pings in a components v2 message against the cap", () => {
		// Discord pings the mentions in a Text Display as it does in content
		const p = new Policy({ mentionCap: 1 });
		const v2 = () => ({
			flags: 1 << 15,
			components: [{ type: 10, content: "@everyone hi" }],
			allowed_mentions: { parse: ["everyone"] },
		});
		expect(msg(v2(), p).r).toEqual({ ok: true, pingsDropped: false });
		const second = msg(v2(), p);
		expect(second.r).toEqual({ ok: true, pingsDropped: true });
		expect((second.body as any).allowed_mentions).toEqual({
			parse: [],
			roles: [],
		});
	});
	it("caps interaction answers' pings per channel, not per interaction", () => {
		// each interaction has its own token: the channel it was used in is what counts
		const channels = new Map([
			["tok-a", "5"],
			["tok-b", "5"],
		]);
		const p = new Policy({
			mentionCap: 1,
			interactionChannel: (token) => channels.get(token),
		});
		const answer = (token: string) => {
			const m = p.match("POST", `/webhooks/1/${token}`)!;
			return verdictOf(
				p.checkMessage(m, {
					content: "@everyone",
					allowed_mentions: { parse: ["everyone"] },
				}),
			);
		};
		expect(answer("tok-a")).toEqual({ ok: true, pingsDropped: false });
		expect(answer("tok-b")).toEqual({ ok: true, pingsDropped: true });
		// and with the channel's own messages
		const inChannel = p.match("POST", "/channels/5/messages")!;
		expect(
			verdictOf(
				p.checkMessage(inChannel, {
					content: "@everyone",
					allowed_mentions: { parse: ["everyone"] },
				}),
			),
		).toEqual({ ok: true, pingsDropped: true });
		// an interaction the edge didn't see counts per token
		expect(answer("tok-unknown")).toEqual({
			ok: true,
			pingsDropped: false,
		});
	});
	it("checks a forum post's first message", () => {
		const p = new Policy();
		const m = p.match("POST", "/channels/1/threads")!;
		const body = { name: "member", message: { content: "@everyone" } };
		const v = p.checkMessage(m, body);
		expect(verdictOf(v)).toEqual({ ok: true, pingsDropped: false });
		expect(v.ok && v.body).toEqual({
			name: "member",
			message: { content: "@everyone", allowed_mentions: { parse: [] } },
		});
		// the body given isn't changed
		expect(body).toEqual({
			name: "member",
			message: { content: "@everyone" },
		});
	});
	it("checks the message inside interaction responses", () => {
		const p = new Policy();
		const m = p.match("POST", "/interactions/1/tok/callback")!;
		const body = { type: 4, data: { content: "@everyone" } };
		const v = p.checkMessage(m, body);
		expect(verdictOf(v)).toEqual({ ok: true, pingsDropped: false });
		expect(v.ok && v.body).toEqual({
			type: 4,
			data: { content: "@everyone", allowed_mentions: { parse: [] } },
		});
		// the body given isn't changed
		expect(body).toEqual({ type: 4, data: { content: "@everyone" } });
		// deferred / modal responses carry no message
		const deferred = { type: 5 };
		expect(p.checkMessage(m, deferred)).toEqual({
			ok: true,
			body: { type: 5 },
			pingsDropped: false,
		});
		// types the bot doesn't send, or a type that isn't a number, would pass unchecked
		for (const other of [
			{ type: "4", data: { content: "@everyone" } },
			{ type: 12, data: { content: "@everyone" } },
			{ data: { content: "@everyone" } },
			"not an object",
		])
			expect(p.checkMessage(m, other), JSON.stringify(other)).toEqual({
				ok: false,
				reason: "unknown interaction response type",
			});
	});
});

describe("rate caps", () => {
	it("refuses bans past the per-guild cap", () => {
		const p = new Policy();
		const ban = (guild: string, now = 1000) =>
			p.countAgainstCap(p.match("PUT", `/guilds/${guild}/bans/9`)!, now);
		for (let i = 0; i < 30; i++) expect(ban("1")).toBe(true);
		expect(ban("1")).toBe(false);
		expect(ban("2")).toBe(true);
		// an id has one spelling, so one cap key: other spellings aren't routes
		for (const other of ["01", "%31", "1 ", "1.0", "-1", "1".repeat(21)])
			expect(
				p.match("PUT", `/guilds/${other}/bans/9`),
				other,
			).toBeUndefined();
		// a minute later it's allowed again
		expect(ban("1", 1000 + 60_001)).toBe(true);
	});
});

describe("mediaType", () => {
	it("reads the boundary parameter, not one inside another parameter's name", () => {
		expect(
			mediaType(
				"multipart/form-data; xboundary=a; boundary=b",
			)?.params.get("boundary"),
		).toBe("b");
		expect(mediaType('Multipart/Form-Data; boundary="x;y"')).toMatchObject({
			essence: "multipart/form-data",
		});
	});
	it("refuses a parameter named twice, and what doesn't parse", () => {
		expect(
			mediaType("multipart/form-data; boundary=a; BOUNDARY=b"),
		).toBeUndefined();
		expect(mediaType("not a type")).toBeUndefined();
		expect(mediaType("")).toBeUndefined();
	});
});

/** Reads a multipart body and writes it out again with `edit`'s payload (as the proxy does). */
const rewrite = (
	body: Buffer,
	boundary: string,
	edit: (payload: unknown) => unknown,
	outBoundary?: string,
) => {
	const read = readMultipart(body, boundary);
	return read && writeMultipart(read, edit(read.payload), outBoundary);
};

describe("readMultipart and writeMultipart", () => {
	it("replaces payload_json and leaves the files byte for byte", () => {
		const file = Buffer.from([0, 1, 2, 255, 13, 10, 45, 45]);
		const body = Buffer.concat([
			Buffer.from(
				'--XyZ\r\nContent-Disposition: form-data; name="files[0]"; filename="a.bin"\r\nContent-Type: application/octet-stream\r\n\r\n',
			),
			file,
			Buffer.from(
				'\r\n--XyZ\r\nContent-Disposition: form-data; name="payload_json"\r\nContent-Type: application/json\r\n\r\n{"content":"@everyone"}\r\n--XyZ--\r\n',
			),
		]);
		const out = rewrite(
			body,
			"XyZ",
			(p) => ({ ...(p as object), allowed_mentions: { parse: [] } }),
			"OUT",
		)!;
		// written again under the edge's own boundary
		expect(out.contentType).toBe("multipart/form-data; boundary=OUT");
		const text = out.body.toString("latin1");
		expect(text.startsWith("--OUT\r\n")).toBe(true);
		expect(text).toContain(
			'{"content":"@everyone","allowed_mentions":{"parse":[]}}\r\n--OUT--\r\n',
		);
		expect(text).not.toContain("XyZ");
		const start = out.body.indexOf("\r\n\r\n") + 4;
		expect(out.body.subarray(start, start + file.length)).toEqual(file);
	});
	it("refuses parts other than payload_json and files", () => {
		// Discord also reads a message's JSON params from form fields, which would pass
		// unchecked: this one pings @everyone, as a message without allowed_mentions does
		const part = (disposition: string, value: string) =>
			`--XyZ\r\nContent-Disposition: ${disposition}\r\n\r\n${value}\r\n`;
		const payload = part('form-data; name="payload_json"', "{}");
		for (const extra of [
			part('form-data; name="content"', "@everyone"),
			part(
				'form-data; name="allowed_mentions"',
				'{"parse":["everyone"]}',
			),
			part('form-data; name=content; name="files[0]"; filename="a"', "x"),
			// two dispositions: which one Discord reads isn't ours to guess
			'--XyZ\r\nContent-Disposition: form-data; name="files[0]"; filename="a"\r\nContent-Disposition: form-data; name="content"\r\n\r\n@everyone\r\n',
			// a second payload: the same
			part('form-data; name="payload_json"', '{"content":"@everyone"}'),
		]) {
			const body = Buffer.from(payload + extra + "--XyZ--\r\n");
			expect(
				rewrite(body, "XyZ", (p) => p),
				extra,
			).toBeUndefined();
		}
		// files alone have no text to check: they pass as they are, under the edge's boundary
		const file = part(
			'form-data; name="files[0]"; filename="a.txt"',
			"@everyone",
		);
		expect(
			rewrite(
				Buffer.from(file + "--XyZ--\r\n"),
				"XyZ",
				(p) => p,
				"OUT",
			)?.body.toString(),
		).toBe(file.replace("--XyZ", "--OUT") + "--OUT--\r\n");
	});
	it("gives up on bodies it can't parse", () => {
		expect(
			rewrite(Buffer.from("garbage"), "XyZ", (p) => p),
		).toBeUndefined();
		expect(
			rewrite(
				Buffer.from(
					'--XyZ\r\nContent-Disposition: form-data; name="payload_json"\r\n\r\n{bad\r\n--XyZ--',
				),
				"XyZ",
				(p) => p,
			),
		).toBeUndefined();
	});
});
