// Error reports (src/observability/report-error.ts): deduplicated per guild by
// fingerprint, ids-only context, purged after ~30 days, and never any message
// content.

import { describe, expect, it, vi } from "vitest";
import { storedDeleteRule } from "../harness/features/autodelete";
import { useBot } from "../harness/bot";
import { Perm } from "../../sim/fake-discord";
import { sleep } from "../../src/lib/sleep";

const DAY = 24 * 60 * 60 * 1000;

describe("error reports", () => {
	const t = useBot({
		async beforeStart(query) {
			const row = (
				guild: string,
				fingerprint: string,
				last_seen: number,
			) =>
				query(
					"insert into error_reports (guild_id, fingerprint, source, message, stack, context, count, first_seen, last_seen) values (?, ?, 'seed', 'seeded', '', '{}', 1, ?, ?)",
					[guild, fingerprint, last_seen, last_seen],
				);
			await row("111", "old", Date.now() - 40 * DAY);
			await row("111", "recent", Date.now() - 2 * DAY);
		},
	});

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		t.discord.deliverGuild(guild);
		return { guild, general, owner: guild.owner };
	}

	it("reports not seen for 30 days are purged at startup", async () => {
		await t.bot.waitForEvent({ event: "errorReportsPurged", count: 1 });
		const rows = await t.bot.query<{ fingerprint: string }>(
			"select fingerprint from error_reports where guild_id = '111'",
		);
		expect(rows.map((r) => r.fingerprint)).toEqual(["recent"]);
	});

	it("a crashing command is one report with a count, keyed by the command, not its text", async () => {
		t.bot.allowErrorLogs();
		const s = setup();
		const codes: string[] = [];
		for (let i = 0; i < 2; i++) {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.owner, "ip!crash");
			const reply = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(reply.body.content).toContain(
				"Something went wrong on inter·punct's side",
			);
			codes.push(
				/this code: `([0-9a-z]+)`/.exec(reply.body.content)![1]!,
			);
		}
		// the report is written after the reply
		const report = async () =>
			(
				await t.bot.query<{
					guild_id: string;
					message: string;
					count: number;
					context: string;
				}>("select * from error_reports where source = 'cmd:crash'")
			).map((r) => ({
				guild: r.guild_id,
				message: r.message,
				count: r.count,
				context: JSON.parse(r.context),
			}));
		await vi.waitFor(async () =>
			expect((await report())[0]?.count).toBe(2),
		);
		// the code shown to the user can be looked up: the report keeps the latest, the log every one
		expect(await report()).toEqual([
			{
				guild: s.guild.id,
				message: "Crash command used",
				count: 2,
				context: {
					channel_id: s.general.id,
					user_id: s.owner.id,
					route: "crash",
					error_code: codes[1],
				},
			},
		]);
		// the log line comes through the bot's stdout, which can arrive after the row
		await vi.waitFor(() => {
			for (const code of codes) expect(t.bot.output()).toContain(code);
		});
	});

	it("a text command whose error answer can't be sent is reported by the dispatcher too", async () => {
		t.bot.allowErrorLogs();
		const s = setup();
		const locked = s.guild.addChannel("locked", {
			overwrites: [
				{
					id: t.discord.botUser.id,
					type: 1,
					allow: 0n,
					deny: Perm.SendMessages,
				},
			],
		});
		t.discord.userSends(locked, s.owner, "ip!crash");
		await t.discord.barrier(locked);
		// the command's own report, and the dispatcher's for the answer that failed
		await vi.waitFor(async () =>
			expect(
				(
					await t.bot.query<{ source: string }>(
						"select source from error_reports where guild_id = ? order by source",
						[s.guild.id],
					)
				).map((r) => r.source),
			).toEqual(["cmd:crash", "text command"]),
		);
	});

	it("message content never reaches the database or the log output", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const role = guild.addRole("some role");
		// a role autodelete rule, as the autodelete panel stores it
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					rules: [storedDeleteRule(1, 1000, { roles: [role.id] })],
					nextId: 2,
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const s = { guild, general, owner: guild.owner };
		const secret = "zebra-secret-reports-7qk2";
		// an unknown command, a known one, a crashing command, and a webhook message
		// through the role autodelete rule (webhook messages have no member)
		for (const text of [
			`ip!${secret}`,
			`ip!help ${secret}`,
			`ip!crash ${secret}`,
		]) {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.owner, text);
			await t.discord.waitForBotMessage(s.general, { after: start });
		}
		t.discord.webhookSends(s.general, "PluralKit proxy", `hello ${secret}`);
		await sleep(500);

		// nothing crashed (ip!crash with an argument is a usage error)
		expect(
			await t.bot.query(
				"select * from error_reports where guild_id = ?",
				[s.guild.id],
			),
		).toEqual([]);
		expect(
			JSON.stringify(await t.bot.query("select * from error_reports")),
		).not.toContain(secret);
		expect(t.bot.output()).not.toContain(secret);
		// commands are logged as ids + the command name only
		expect(t.bot.output()).toMatch(
			new RegExp(
				`commands: run guild=${s.guild.id} channel=${s.general.id} user=${s.owner.id} command=help`,
			),
		);
	});

	it("first_seen and last_seen are stored as integers (ms)", async () => {
		t.bot.allowErrorLogs();
		const s = setup();
		const before = Date.now();
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.owner, "ip!crash");
		await t.discord.waitForBotMessage(s.general, { after: start });
		const sqlite = !process.env.TEST_PG_URL;
		const typeOf = (column: string) =>
			sqlite ? `typeof(${column})` : `pg_typeof(${column})::text`;
		const read = async () =>
			(
				await t.bot.query<{
					first: string;
					last: string;
					seen: unknown;
				}>(
					`select ${typeOf("first_seen")} as first, ${typeOf("last_seen")} as last, last_seen as seen from error_reports where guild_id = ?`,
					[s.guild.id],
				)
			)[0];
		await vi.waitFor(async () => expect(await read()).toBeDefined());
		const row = (await read())!;
		const kind = sqlite ? "integer" : "bigint";
		expect([row.first, row.last]).toEqual([kind, kind]);
		expect(Number(row.seen)).toBeGreaterThanOrEqual(before);
	});
});
