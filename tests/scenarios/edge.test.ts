// The edge (src/edge) in front of the bot: the bot's REST calls go over a unix socket to
// the edge, which adds the token if the policy allows the call. These tests play a
// compromised bot: they send requests to the edge's socket directly and check what reaches
// the fake Discord.

import http from "node:http";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { freePort, useBot } from "../harness/bot";
import type { ReceivedEvent } from "../harness/start-bot";
import { edgeSocketPath } from "../../src/edge-protocol/socket-path";
import { REFUSED_HEADER } from "../../src/edge-protocol/protocol";

type Res = { status: number; body: any; refused?: string };

const metricsPort = await freePort();

/** The edge's refusals and dropped pings so far, as "reason method route". */
function edgeEvents(events: readonly ReceivedEvent[]): string[] {
	return events.flatMap((e) =>
		e.event === "edgeRefused"
			? [`refused ${e.reason} ${e.method} ${e.route}`]
			: e.event === "edgeMentionsCapped"
				? [`mentions capped ${e.method} ${e.route}`]
				: [],
	);
}

describe("edge", () => {
	const t = useBot({
		edgeEnv: {
			INTERPUNCT_EDGE_MENTION_CAP: "2",
			INTERPUNCT_EDGE_METRICS_PORT: String(metricsPort),
		},
	});

	async function scrape(): Promise<string> {
		const res = await fetch(`http://127.0.0.1:${metricsPort}/metrics`);
		expect(res.status).toBe(200);
		return res.text();
	}
	const value = (text: string, series: string) => {
		const line = text.split("\n").find((l) => l.startsWith(series + " "));
		return line ? Number(line.slice(series.length + 1)) : 0;
	};

	/** A request to the edge's REST socket, the way the bot would send it. */
	function edgeRequest(
		method: string,
		route: string,
		body?: unknown,
		opts: { auth?: boolean; raw?: Buffer; contentType?: string } = {},
	): Promise<Res> {
		const payload =
			opts.raw ??
			(body === undefined
				? undefined
				: Buffer.from(JSON.stringify(body)));
		return new Promise((resolve, reject) => {
			const req = http.request(
				{
					socketPath: edgeSocketPath(
						path.join(t.bot.configDir, "edge"),
						"rest",
					),
					method,
					path: "/api/v10" + route,
					headers: {
						...(opts.auth === false
							? {}
							: { authorization: "Bot not-the-token" }),
						...(payload
							? {
									"content-type":
										opts.contentType ?? "application/json",
									"content-length": payload.length,
								}
							: {}),
					},
				},
				(res) => {
					const chunks: Buffer[] = [];
					res.on("data", (c) => chunks.push(c));
					res.on("end", () => {
						const text = Buffer.concat(chunks).toString();
						resolve({
							status: res.statusCode!,
							body: text ? JSON.parse(text) : undefined,
							refused: res.headers[REFUSED_HEADER] as
								string | undefined,
						});
					});
				},
			);
			req.on("error", reject);
			req.end(payload);
		});
	}

	function setup() {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, channel, member };
	}

	it("the bot works through the edge, and the edge adds the real token", async () => {
		const { channel, member } = setup();
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!help");
		const call = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(call.authorization).toBe(`Bot ${t.discord.token}`);
	});

	it("refuses routes the bot doesn't use, without reaching Discord", async () => {
		const { guild } = setup();
		t.bot.allowEdgeRefusals();
		const start = t.discord.mark();
		for (const [method, route, body] of [
			["PATCH", "/users/@me", { username: "pwned" }],
			["DELETE", `/guilds/${guild.id}`],
			[
				"POST",
				`/guilds/${guild.id}/roles`,
				{ name: "admin", permissions: "8" },
			],
			["DELETE", `/users/@me/guilds/${guild.id}`],
			["GET", `/channels/1/../../users/@me`],
		] as const) {
			const res = await edgeRequest(method, route, body);
			expect(res.status, `${method} ${route}`).toBe(403);
			expect(res.body.message).toMatch(/^interpunct-edge: refused/);
			// the refusal's class
			expect(res.refused).toBe("route");
		}
		expect(t.discord.callsSince(start)).toEqual([]);
		// (the edge's events arrive on their own schedule: wait for them, so they count for this test)
		await vi.waitFor(() =>
			expect(edgeEvents(t.bot.events())).toContain(
				"refused route not allowed GET (bad path)",
			),
		);
		expect(edgeEvents(t.bot.events())).toContain(
			"refused route not allowed PATCH /users/@me",
		);
		// ids and tokens aren't logged
		expect(t.bot.edgeOutput()).not.toContain(guild.id);
	});

	it("turns pings off on messages that don't say, and refuses parse: roles", async () => {
		const { channel } = setup();
		const start = t.discord.mark();
		expect(
			(
				await edgeRequest("POST", `/channels/${channel.id}/messages`, {
					content: "@everyone <@&1>",
				})
			).status,
		).toBe(200);
		const call = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(call.body.allowed_mentions).toEqual({ parse: [] });

		t.bot.allowEdgeRefusals();
		const res = await edgeRequest(
			"POST",
			`/channels/${channel.id}/messages`,
			{ content: "<@&1>", allowed_mentions: { parse: ["roles"] } },
		);
		expect(res.status).toBe(403);
		expect(res.refused).toBe("mention");
		expect(t.discord.callsSince(start)).toHaveLength(1);
		await vi.waitFor(() =>
			expect(edgeEvents(t.bot.events())).toContain(
				"refused allowed_mentions.parse roles POST /channels/:channel/messages",
			),
		);
	});

	it("allows pings the bot asked for, up to the per-channel cap", async () => {
		const { channel } = setup();
		t.discord.allowPings();
		const start = t.discord.mark();
		const ping = {
			content: "@everyone hi",
			allowed_mentions: { parse: ["everyone"] },
		};
		for (let i = 0; i < 3; i++)
			expect(
				(
					await edgeRequest(
						"POST",
						`/channels/${channel.id}/messages`,
						ping,
					)
				).status,
			).toBe(200);
		const sent = t.discord
			.callsSince(
				start,
				(c) => c.route === "POST /channels/:channel/messages",
			)
			.map((c) => c.body.allowed_mentions);
		// INTERPUNCT_EDGE_MENTION_CAP=2: the third is sent without the ping
		expect(sent).toEqual([
			{ parse: ["everyone"] },
			{ parse: ["everyone"] },
			{ parse: [], roles: [] },
		]);
		await vi.waitFor(() =>
			expect(edgeEvents(t.bot.events())).toContain(
				"mentions capped POST /channels/:channel/messages",
			),
		);
	});

	it("rewrites allowed_mentions inside file uploads", async () => {
		const { channel } = setup();
		const start = t.discord.mark();
		const raw = Buffer.from(
			'--b0undary\r\nContent-Disposition: form-data; name="files[0]"; filename="a.txt"\r\nContent-Type: text/plain\r\n\r\nfile text\r\n' +
				'--b0undary\r\nContent-Disposition: form-data; name="payload_json"\r\nContent-Type: application/json\r\n\r\n{"content":"@everyone"}\r\n--b0undary--\r\n',
		);
		const res = await edgeRequest(
			"POST",
			`/channels/${channel.id}/messages`,
			undefined,
			{ raw, contentType: "multipart/form-data; boundary=b0undary" },
		);
		expect(res.status).toBe(200);
		const call = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(call.body.allowed_mentions).toEqual({ parse: [] });
		expect(call.body._files).toEqual([
			{ field: "files[0]", filename: "a.txt", content: "file text" },
		]);
	});

	it("refuses message bodies it can't read, without reaching Discord", async () => {
		const { channel } = setup();
		t.bot.allowEdgeRefusals();
		const start = t.discord.mark();
		const route = `/channels/${channel.id}/messages`;
		for (const [raw, contentType, reason] of [
			[Buffer.from("{not json"), "application/json", "bad json"],
			[
				Buffer.from("no delimiter here"),
				"multipart/form-data; boundary=b0undary",
				"bad multipart",
			],
			[
				Buffer.from("content=hi"),
				"text/plain",
				"unexpected content type",
			],
		] as const) {
			const res = await edgeRequest("POST", route, undefined, {
				raw,
				contentType,
			});
			expect(res, reason).toEqual({
				status: 403,
				body: {
					message: `interpunct-edge: refused (${reason})`,
					code: 0,
				},
				refused: "body",
			});
		}
		const big = await edgeRequest("POST", route, undefined, {
			raw: Buffer.alloc(26 * 1024 * 1024 + 1, 0x20),
		});
		expect(big).toEqual({
			status: 403,
			body: {
				message: "interpunct-edge: refused (body too large)",
				code: 0,
			},
			refused: "body",
		});
		expect(t.discord.callsSince(start)).toEqual([]);
		await vi.waitFor(() =>
			expect(edgeEvents(t.bot.events())).toEqual(
				expect.arrayContaining([
					"refused bad json POST /channels/:channel/messages",
					"refused bad multipart POST /channels/:channel/messages",
					"refused unexpected content type POST /channels/:channel/messages",
					"refused body too large POST /channels/:channel/messages",
				]),
			),
		);
	});

	it("refuses a path or query with characters a client could cut it at ('#') or rewrite, without reaching Discord", async () => {
		const { guild, member } = setup();
		const role = guild.addRole("cool");
		t.bot.allowEdgeRefusals();
		const start = t.discord.mark();
		// checked as "remove a role from a member", it would reach Discord as a kick:
		// HTTP clients drop the "#" and what follows it
		const res = await edgeRequest(
			"DELETE",
			`/guilds/${guild.id}/members/${member.id}#/roles/${role.id}`,
		);
		expect(res.status).toBe(403);
		expect(res.refused).toBe("route");
		// the same for a query string with a character outside RFC 3986's query
		const badQuery = await edgeRequest(
			"GET",
			`/channels/${guild.id}/messages?limit=1<2`,
		);
		expect(badQuery.status).toBe(403);
		expect(badQuery.refused).toBe("route");
		expect(t.discord.callsSince(start)).toEqual([]);
		await vi.waitFor(() =>
			expect(edgeEvents(t.bot.events())).toEqual(
				expect.arrayContaining([
					"refused route not allowed DELETE (bad path)",
					"refused route not allowed GET (bad path)",
				]),
			),
		);
	});

	it("caps mass bans per guild", async () => {
		const { guild } = setup();
		t.bot.allowEdgeRefusals();
		const results: number[] = [];
		for (let i = 0; i < 32; i++)
			results.push(
				(
					await edgeRequest(
						"PUT",
						`/guilds/${guild.id}/bans/${1000 + i}`,
					)
				).status,
			);
		expect(results.filter((s) => s === 204)).toHaveLength(30);
		expect(results.slice(30)).toEqual([403, 403]);
		await vi.waitFor(() =>
			expect(
				edgeEvents(t.bot.events()).filter(
					(e) =>
						e === "refused rate cap PUT /guilds/:guild/bans/:user",
				),
			).toHaveLength(2),
		);
	});

	it("doesn't put the token on interaction routes", async () => {
		const start = t.discord.mark();
		const res = await edgeRequest(
			"POST",
			"/webhooks/123/some-interaction-token",
			{ content: "x" },
			{ auth: true },
		);
		// unknown interaction on the fake, but it got there without the bot token
		const call = t.discord
			.callsSince(start)
			.find((c) => c.path.startsWith("/webhooks/"));
		expect(call?.authorization).toBeUndefined();
		expect(res.status).not.toBe(403);
		// the fake records the followup to an interaction it doesn't know; that's this test's doing
		expect(
			t.discord.interactionErrors.splice(0).map((e) => e.interaction),
		).toEqual(["some-interaction-token"]);
	});

	it("serves its own metrics: refusals, forwarded calls, shard status, without ids", async () => {
		const { guild } = setup();
		const before = await scrape();
		t.bot.allowEdgeRefusals();
		await edgeRequest("PATCH", "/users/@me", { username: "x" });
		await edgeRequest("POST", "/channels/1/messages", {
			content: "x",
			allowed_mentions: { parse: ["roles"] },
		});
		const after = await scrape();
		const delta = (s: string) => value(after, s) - value(before, s);
		// by route template; a route off the allowlist has none (its path isn't a label)
		expect(
			delta(
				`interpunct_edge_refused_total{reason="route",method="_unmatched",route="_unmatched"}`,
			),
		).toBe(1);
		expect(
			delta(
				`interpunct_edge_refused_total{reason="mention",method="POST",route="/channels/:channel/messages"}`,
			),
		).toBe(1);
		// every reason has a series from the start, so the alert rules have one
		expect(
			value(
				after,
				`interpunct_edge_refused_total{reason="gateway",method="_gateway",route="_gateway"}`,
			),
		).toBe(0);
		expect(value(after, `interpunct_edge_shard_ready{shard="0"}`)).toBe(1);
		expect(value(after, `interpunct_edge_bot_connections`)).toBe(1);
		expect(
			value(after, `interpunct_edge_rest_requests_total{status="2xx"}`),
		).toBeGreaterThan(0);
		expect(after).toMatch(
			/^interpunct_edge_backpressure_pauses_total \d+$/m,
		);
		expect(after).toMatch(
			/^interpunct_edge_shard_events_total\{shard="0",event="ready"\} 1$/m,
		);
		expect(after).not.toContain(guild.id);
		expect(after).not.toContain(t.discord.token);
		expect((await fetch(`http://127.0.0.1:${metricsPort}/`)).status).toBe(
			404,
		);
		await vi.waitFor(() =>
			expect(
				edgeEvents(t.bot.events()).some((e) =>
					e.startsWith("refused allowed_mentions.parse roles"),
				),
			).toBe(true),
		);
	});

	it("counts an interaction response the policy refused as refused", async () => {
		const { channel, member } = setup();
		t.bot.allowEdgeRefusals();
		// the bot answers the ping too, and the fake, which doesn't know this interaction,
		// says it's unknown: the bot reports that
		t.bot.allowErrorLogs();
		const outputFrom = t.bot.output().length;
		const series = `interpunct_edge_interactions_total{type="other",result="refused"}`;
		const before = value(await scrape(), series);
		// an interaction the bot ignores (a ping), answered with a message the policy refuses
		const id = String(BigInt(Date.now()) << 22n);
		t.discord.dispatch("INTERACTION_CREATE", {
			id,
			application_id: t.discord.botUser.id,
			type: 1,
			token: "tok",
			version: 1,
			channel_id: channel.id,
			user: { id: member.id, username: member.username },
		});
		// retried until the edge has seen the interaction arrive (a refusal for an
		// interaction it hasn't seen, or has already counted, counts nothing)
		await vi.waitFor(async () => {
			const res = await edgeRequest(
				"POST",
				`/interactions/${id}/tok/callback`,
				{
					type: 4,
					data: {
						content: "<@&1>",
						allowed_mentions: { parse: ["roles"] },
					},
				},
				{ auth: false },
			);
			expect(res.status).toBe(403);
			expect(value(await scrape(), series) - before).toBe(1);
		});
		await vi.waitFor(
			() =>
				expect(t.bot.output().slice(outputFrom)).toMatch(
					/error reports: reported .*code=10062/,
				),
			{ timeout: 8_000 },
		);
		t.discord.interactionErrors.splice(0);
	});

	it("measures interactions, guilds, REST latency and the identify budget", async () => {
		t.bot.allowErrorLogs();
		const { guild, channel, member } = setup();
		const before = await scrape();
		const outputFrom = t.bot.output().length;

		// an interaction answered in time, and one answered after Discord's 3 s limit
		const ix = t.discord.slashCommand(channel, member, "test");
		await t.discord.waitForInteractionResponse(ix, { timeout: 8_000 });
		t.discord.interactionDeadlineMs = 0;
		try {
			t.discord.slashCommand(channel, member, "test");
			await vi.waitFor(
				() =>
					expect(
						t.discord.interactionErrors.map((e) => e.code),
					).toContain(10062),
				{ timeout: 8_000 },
			);
		} finally {
			t.discord.interactionDeadlineMs = 3000;
		}
		t.discord.interactionErrors.splice(0);
		// the bot reports the late answer: wait for it, or it lands in the next test's output
		await vi.waitFor(
			() =>
				expect(t.bot.output().slice(outputFrom)).toMatch(
					/error reports: reported .*code=10062/,
				),
			{ timeout: 8_000 },
		);

		// a join, a member joining, an outage, a removal
		const other = t.discord.createGuild();
		other.addChannel("general");
		t.discord.deliverGuild(other);
		other.addMember(t.discord.createUser("bob"));
		t.discord.guildOutage(guild);
		t.discord.botRemovedFromGuild(other);
		// the edge counts each event as it relays it to the bot
		await t.discord.eventsHandled();
		const after = await scrape();
		const delta = (s: string) => value(after, s) - value(before, s);

		expect(
			delta(
				`interpunct_edge_interactions_total{type="slash",result="ok"}`,
			),
		).toBe(1);
		expect(
			delta(
				`interpunct_edge_interactions_total{type="slash",result="unknown_interaction"}`,
			),
		).toBe(1);
		// labelled by the callback's response type (this command replies at once)
		expect(after).toMatch(
			/^interpunct_edge_interaction_response_seconds_bucket\{type="slash",response="channel_message_with_source",le="3"\} [1-9]/m,
		);

		expect(
			delta(`interpunct_edge_guild_events_total{event="joined"}`),
		).toBe(1);
		expect(
			delta(`interpunct_edge_guild_events_total{event="unavailable"}`),
		).toBe(1);
		expect(
			delta(`interpunct_edge_guild_events_total{event="removed"}`),
		).toBe(1);
		// `guild` is still installed (unavailable), `other` is gone
		expect(delta(`interpunct_edge_guilds{shard="0"}`)).toBe(0);
		expect(
			value(after, `interpunct_edge_guilds_unavailable{shard="0"}`),
		).toBeGreaterThanOrEqual(1);
		expect(value(after, "interpunct_edge_guild_members")).toBeGreaterThan(
			0,
		);

		expect(after).toMatch(
			/^interpunct_edge_rest_duration_seconds_count\{method="POST",route="\/interactions\/:interaction\/:token\/callback"\} [1-9]/m,
		);
		// the fake's GET /gateway/bot: 1000 identifies a day, none used
		expect(value(after, "interpunct_edge_session_start_remaining")).toBe(
			1000,
		);
		expect(value(after, "interpunct_edge_session_start_total")).toBe(1000);
		expect(
			value(
				after,
				"interpunct_edge_session_start_reset_timestamp_seconds",
			),
		).toBeGreaterThan(1.7e9);

		expect(after).not.toMatch(/(?<![\d.])\d{17,20}(?![\d.])/);
	});
});
