// Behind the edge with several shards: the edge runs them (shard count from GET /gateway/bot),
// one bot process gets all of them, and the bot never has the token.

import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { freePort, useBot } from "../harness/bot";
import { shardOf, snowflake } from "../harness/fake-discord";
import { edgeSocketPath } from "../../src/edge-protocol/socket-path";
import { sleep } from "../../src/lib/sleep";

describe("edge with two shards", () => {
	const t = useBot({ shards: 2 });

	/** A guild whose events go to `shard`. */
	function guildOn(shard: number) {
		let id: string;
		do id = snowflake();
		while (shardOf(id, 2) !== shard);
		const guild = t.discord.createGuild({ id });
		const channel = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, channel, member };
	}

	it("the edge identifies both shards with the token; the bot has none", async () => {
		// the start's identifies: a test that restarts or reconnects a shard adds more
		const shards = t.discord.identifies.slice(0, 2).map((i) => i.shard);
		expect(shards.sort()).toEqual([
			[0, 2],
			[1, 2],
		]);
		expect(
			t.discord.identifies.every((i) => i.token === t.discord.token),
		).toBe(true);
		expect(
			fs.readFileSync(path.join(t.bot.configDir, "config.json"), "utf-8"),
		).not.toContain(t.discord.token);
		expect(
			fs.readFileSync(`/proc/${t.bot.proc.pid}/environ`, "utf-8"),
		).not.toContain(t.discord.token);
		expect(t.bot.output()).not.toContain(t.discord.token);
	});

	it("answers on both shards", async () => {
		for (const shard of [0, 1]) {
			const { channel, member } = guildOn(shard);
			const start = t.discord.mark();
			t.discord.userSends(channel, member, "ip!help");
			await t.discord.waitForBotMessage(channel, { after: start });
		}
	});

	it("joins are counted once; the GUILD_CREATEs after a restart's READY aren't joins", async () => {
		const ids = [guildOn(0).guild.id, guildOn(1).guild.id];
		for (const id of ids)
			await t.bot.waitForEvent({ event: "guildJoined", guild: id });
		const from = t.bot.events().length;
		const joins = () =>
			t.bot
				.events()
				.slice(from)
				.filter((e) => e.event === "guildJoined");
		await t.bot.restart();
		// both shards delivered every guild again, as GUILD_CREATE after READY
		await vi.waitFor(() => expect(t.discord.identifies.length).toBe(4), {
			timeout: 15_000,
		});
		await t.discord.eventsHandled();
		expect(joins()).toEqual([]);
		// and the bot answers on both shards after the restart
		for (const shard of [0, 1]) {
			const { channel, member } = guildOn(shard);
			const start = t.discord.mark();
			t.discord.userSends(channel, member, "ip!help");
			await t.discord.waitForBotMessage(channel, { after: start });
		}
		expect(joins()).toHaveLength(2);
	}, 40_000);

	/** A raw connection to the edge's gateway socket: what a compromised bot could send. */
	function gatewayClient() {
		const sock = net.connect(
			edgeSocketPath(path.join(t.bot.configDir, "edge"), "gateway"),
		);
		const lines: any[] = [];
		let buf = "";
		sock.setEncoding("utf8");
		sock.on("data", (c: string) => {
			buf += c;
			let nl;
			while ((nl = buf.indexOf("\n")) >= 0) {
				lines.push(JSON.parse(buf.slice(0, nl)));
				buf = buf.slice(nl + 1);
			}
		});
		const closed = new Promise<void>((r) => sock.on("close", () => r()));
		return {
			send: (m: unknown) => sock.write(JSON.stringify(m) + "\n"),
			lines,
			closed,
			sock,
		};
	}

	it("refuses a second bot process for shards that have one, and intents the bot doesn't use", async () => {
		const a = gatewayClient();
		a.send({ t: "hello", process: 0, processes: 1, intents: 1 });
		await a.closed;
		expect(a.lines).toEqual([]);
		await vi.waitFor(() =>
			expect(
				t.bot
					.events()
					.some(
						(e) =>
							e.event === "edgeClosedBotConnection" &&
							e.reason ===
								"shard(s) 0,1 already have a bot process",
					),
			).toBe(true),
		);

		const b = gatewayClient();
		b.send({ t: "hello", process: 0, processes: 1, intents: 1 << 8 }); // GUILD_PRESENCES
		await b.closed;
		await vi.waitFor(() =>
			expect(
				t.bot
					.events()
					.some(
						(e) =>
							e.event === "edgeClosedBotConnection" &&
							e.reason.startsWith("intents not allowed"),
					),
			).toBe(true),
		);

		// the real bot is unaffected
		const { channel, member } = guildOn(1);
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!help");
		await t.discord.waitForBotMessage(channel, { after: start });
	});
});

const metricsPort = await freePort();

describe("edge with two bot processes", () => {
	// this bot is process 0 of 2 (shard 0); the test plays process 1 (shard 1)
	const t = useBot({
		shards: 2,
		env: { INTERPUNCT_BOT_PROCESS: "0/2" },
		edgeEnv: { INTERPUNCT_EDGE_METRICS_PORT: String(metricsPort) },
	});

	it("gives each process its shards, relays them, and only forwards presence and member requests", async () => {
		expect(t.discord.identifies.map((i) => i.shard)).toEqual([[0, 2]]);
		const sock = net.connect(
			edgeSocketPath(path.join(t.bot.configDir, "edge"), "gateway"),
		);
		const lines: any[] = [];
		let buf = "";
		sock.setEncoding("utf8");
		sock.on("data", (c: string) => {
			buf += c;
			let nl;
			while ((nl = buf.indexOf("\n")) >= 0) {
				lines.push(JSON.parse(buf.slice(0, nl)));
				buf = buf.slice(nl + 1);
			}
		});
		const send = (m: unknown) => sock.write(JSON.stringify(m) + "\n");
		send({ t: "hello", process: 1, processes: 2, intents: 1 });
		await vi.waitFor(() =>
			expect(lines[0]).toEqual({
				t: "hello",
				shardCount: 2,
				shardIds: [1],
			}),
		);
		send({ t: "start", presence: null });
		// one identify queue for all bot processes: max_concurrency 1 means 5 s between identifies
		await vi.waitFor(
			() => expect(lines.some((l) => l.t === "started")).toBe(true),
			{ timeout: 10_000 },
		);
		expect(t.discord.identifies.map((i) => i.shard)).toEqual([
			[0, 2],
			[1, 2],
		]);
		await vi.waitFor(
			() =>
				expect(
					lines.some((l) => l.event === "ready" && l.shard === 1),
				).toBe(true),
			{ timeout: 10_000 },
		);

		t.bot.allowEdgeRefusals();
		// presence goes through; a voice state update (op 4) doesn't
		send({
			t: "send",
			shard: 1,
			d: {
				op: 3,
				d: {
					since: null,
					activities: [],
					status: "online",
					afk: false,
				},
			},
		});
		await vi.waitFor(() =>
			expect(
				(t.discord.presence as { status?: string } | null)?.status,
			).toBe("online"),
		);
		send({
			t: "send",
			shard: 1,
			d: {
				op: 4,
				d: {
					guild_id: "1",
					channel_id: "2",
					self_mute: false,
					self_deaf: false,
				},
			},
		});
		await vi.waitFor(() =>
			expect(
				t.bot
					.events()
					.some(
						(e) =>
							e.event === "edgeRefused" &&
							e.where === "gateway" &&
							e.reason.startsWith("opcode 4"),
					),
			).toBe(true),
		);
		const metrics = await (
			await fetch(`http://127.0.0.1:${metricsPort}/metrics`)
		).text();
		expect(metrics).toContain(
			`interpunct_edge_refused_total{reason="gateway",method="_gateway",route="_gateway"} 1`,
		);
		expect(metrics).toContain(`interpunct_edge_shard_ready{shard="0"} 1`);
		expect(metrics).toContain(`interpunct_edge_shard_ready{shard="1"} 1`);
		expect(metrics).toContain(`interpunct_edge_bot_connections 2`);

		// member requests: at most 5 per guild per minute
		let memberGuildId: string;
		do memberGuildId = snowflake();
		while (shardOf(memberGuildId, 2) !== 1);
		const memberGuild = t.discord.createGuild({ id: memberGuildId });
		memberGuild.addMember(t.discord.createUser("member"));
		t.discord.deliverGuild(memberGuild);
		const chunks = () =>
			lines.filter(
				(l) =>
					l.event === "dispatch" &&
					l.data.t === "GUILD_MEMBERS_CHUNK" &&
					l.data.d.guild_id === memberGuildId,
			).length;
		for (let i = 0; i < 6; i++)
			send({
				t: "send",
				shard: 1,
				d: {
					op: 8,
					d: { guild_id: memberGuildId, query: "", limit: 0 },
				},
			});
		await vi.waitFor(() =>
			expect(
				t.bot
					.events()
					.some(
						(e) =>
							e.event === "edgeRefused" &&
							e.where === "gateway" &&
							e.reason.startsWith("member request cap"),
					),
			).toBe(true),
		);
		await vi.waitFor(() => expect(chunks()).toBe(5));
		await sleep(200);
		expect(chunks()).toBe(5);

		// leaving closes that shard only
		sock.destroy();
		await vi.waitFor(() =>
			expect(t.bot.events()).toContainEqual(
				expect.objectContaining({ event: "edgeBotLeft", shards: [1] }),
			),
		);
		const afterLeave = await (
			await fetch(`http://127.0.0.1:${metricsPort}/metrics`)
		).text();
		expect(afterLeave).toContain(
			`interpunct_edge_shard_ready{shard="1"} 0`,
		);
		let id: string;
		do id = snowflake();
		while (shardOf(id, 2) !== 0);
		const guild = t.discord.createGuild({ id });
		const channel = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!help");
		await t.discord.waitForBotMessage(channel, { after: start });
	});
});

describe("edge, a bot process that sends start twice", () => {
	// this bot is process 0 of 2 (shard 0); the test plays process 1 (shard 1)
	const t = useBot({
		shards: 2,
		env: { INTERPUNCT_BOT_PROCESS: "0/2" },
	});

	it(
		"a second start in the same read closes the connection, and leaves no shard connected",
		{ timeout: 30_000 },
		async () => {
			const sock = net.connect(
				edgeSocketPath(path.join(t.bot.configDir, "edge"), "gateway"),
			);
			const lines: any[] = [];
			let buf = "";
			sock.setEncoding("utf8");
			sock.on("data", (c: string) => {
				buf += c;
				let nl;
				while ((nl = buf.indexOf("\n")) >= 0) {
					lines.push(JSON.parse(buf.slice(0, nl)));
					buf = buf.slice(nl + 1);
				}
			});
			sock.write(
				JSON.stringify({
					t: "hello",
					process: 1,
					processes: 2,
					intents: 1,
				}) + "\n",
			);
			await vi.waitFor(() => expect(lines[0]?.t).toBe("hello"));
			const start = JSON.stringify({ t: "start", presence: null }) + "\n";
			t.bot.allowEdgeRefusals();
			const closed = new Promise((r) => sock.once("close", r));
			sock.write(start + start);
			// the second start breaks the protocol: the edge closes the connection
			await closed;
			await vi.waitFor(() =>
				expect(t.bot.events()).toContainEqual(
					expect.objectContaining({
						event: "edgeClosedBotConnection",
						reason: "start out of order",
					}),
				),
			);
			// the refusal came before the first start went on: shard 1 was never started
			// (the edge logs "starting shards" before the refusal if it was)
			expect(t.bot.edgeOutput()).not.toMatch(
				/starting shards shards=1\b/,
			);
			expect(t.discord.connectedShards()).toEqual([0]);
		},
	);
});

describe("edge with the launcher and two bot processes", () => {
	// production layout: src/launcher.ts starts the bot processes (here one shard each)
	const t = useBot({ shards: 2, botProcesses: 2 });

	it("ip!stats counts every bot process's servers", async () => {
		const made: { channel: any; member: any }[] = [];
		let members = 0;
		for (const shard of [0, 1, 1]) {
			let id: string;
			do id = snowflake();
			while (shardOf(id, 2) !== shard);
			const guild = t.discord.createGuild({ id });
			const channel = guild.addChannel("general");
			const member = t.discord.createUser("member");
			guild.addMember(member);
			t.discord.deliverGuild(guild);
			members += guild.members.size;
			made.push({ channel, member });
			// each process has its own gateway connection, so the other process can still be
			// reading its GUILD_CREATEs when this one gets the ip!stats MESSAGE_CREATE; the
			// join is logged as the GUILD_CREATE is applied
			await t.bot.waitForEvent({ event: "guildJoined", guild: id });
		}
		const { channel, member } = made[0]!;
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!stats");
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /Statistics/,
		});
		// 1 guild on shard 0 (this process), 2 on shard 1 (the other)
		expect(reply.body.content).toMatch(
			/\*\*Servers\*\*: 3 total, 1 on this shard/,
		);
		expect(reply.body.content).toMatch(/\*\*Shards\*\*: 0: 1, 1: 2/);
		// users: every guild's member count (GUILD_CREATE's member_count), both processes'
		expect(reply.body.content).toContain(`Serving about ${members} users.`);
	});
});
