// Feature-usage counters (src/usage.ts, table usage_daily): counts by command ×
// invocation kind × result, distinct guilds per key, and never any content or ids
// (plans/modernization.md, Phase 4 "Feature-usage data for product decisions").
//
// The bot flushes every second here (INTERPUNCT_USAGE_FLUSH_SECONDS=1; 5 minutes in
// production), so rows appear on the flush timer. Tests share the bot and its table:
// each one uses fresh guilds and checks how the totals changed.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { type FakeChannel, type FakeUser } from "../harness/fake-discord";
import { ownGet } from "../../src/lib/safekeys";

type Totals = Record<string, { count: number; guilds: number }>;

describe("usage counters", () => {
	const t = useBot({
		env: { INTERPUNCT_USAGE_FLUSH_SECONDS: "1" },
		async beforeStart(query) {
			// retention: rows older than 400 days are deleted
			const row = (day: string) =>
				query(
					"insert into usage_daily (day, shard, metric, key, count, guilds) values (?, 3, 'seed', 'x', 1, 1)",
					[day],
				);
			await row("2000-01-01");
			await row(
				new Date(Date.now() - 390 * 86_400_000)
					.toISOString()
					.slice(0, 10),
			);
		},
	});

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const auto = guild.addChannel("auto");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, auto, member, owner: guild.owner };
	}

	async function run(
		channel: FakeChannel,
		user: FakeUser,
		text: string,
	): Promise<string> {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		return t.discord.redact(reply.body.content ?? "");
	}

	/** "metric key" → count/guilds summed over days and shards (the `_30d` rows apart). */
	async function totals(): Promise<Totals> {
		const rows = await t.bot.query<{
			metric: string;
			key: string;
			count: number;
			guilds: number;
		}>("select metric, key, count, guilds from usage_daily");
		const out = new Map<string, { count: number; guilds: number }>();
		for (const r of rows) {
			if (r.metric.endsWith("_30d")) continue;
			const k = r.metric + " " + r.key;
			const total = out.get(k) ?? { count: 0, guilds: 0 };
			total.count += Number(r.count);
			total.guilds += Number(r.guilds);
			out.set(k, total);
		}
		return Object.fromEntries(out);
	}

	/**
	 * The totals once everything done so far has been flushed (the flush runs every
	 * second): take this as the baseline before the actions a test counts.
	 */
	async function settled(): Promise<Totals> {
		await new Promise((r) => setTimeout(r, 1500));
		return await totals();
	}

	/** Wait until the listed totals grew by exactly these amounts (guilds: new distinct guilds). */
	async function expectGrowth(
		before: Totals,
		expected: Totals,
		timeout = 8000,
	): Promise<void> {
		const growth = (now: Totals) =>
			Object.fromEntries(
				Object.keys(expected).map((k) => [
					k,
					{
						count:
							(ownGet(now, k)?.count ?? 0) -
							(ownGet(before, k)?.count ?? 0),
						guilds:
							(ownGet(now, k)?.guilds ?? 0) -
							(ownGet(before, k)?.guilds ?? 0),
					},
				]),
			);
		const deadline = Date.now() + timeout;
		let now = await totals();
		while (
			Date.now() < deadline &&
			JSON.stringify(growth(now)) !== JSON.stringify(expected)
		) {
			await new Promise((r) => setTimeout(r, 200));
			now = await totals();
		}
		expect(growth(now)).toEqual(expected);
	}

	it("text commands by invocation kind: default prefix, mention, custom prefix", async () => {
		const s = setup();
		const before = await settled();
		// ping replies "Pong!" or "*misses*"
		expect(await run(s.general, s.owner, "ip!ping")).toMatch(/Pong|misses/);
		expect(
			await run(s.general, s.owner, `<@${t.discord.botUser.id}> ping`),
		).toMatch(/Pong|misses/);
		await run(s.general, s.owner, "ip!set prefix $");
		expect(await run(s.general, s.owner, "$ping")).toMatch(/Pong|misses/);

		await expectGrowth(before, {
			"kind prefix_default": { count: 2, guilds: 1 },
			"kind mention": { count: 1, guilds: 1 },
			"kind prefix_custom": { count: 1, guilds: 1 },
			"command prefix_default|ping": { count: 1, guilds: 1 },
			"command prefix_default|set prefix": { count: 1, guilds: 1 },
			"command mention|ping": { count: 1, guilds: 1 },
			"command prefix_custom|ping": { count: 1, guilds: 1 },
			"result prefix_default|ping|ok": { count: 1, guilds: 1 },
			"result mention|ping|ok": { count: 1, guilds: 1 },
			"result prefix_custom|ping|ok": { count: 1, guilds: 1 },
			// prefix commands need the Message Content intent; mentions don't
			"message_content text_command": { count: 3, guilds: 1 },
		});
	});

	it("text commands in DMs: kind dm, no guild, no Message Content use", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.member);
		const before = await settled();
		expect(await run(dm, s.member, "ping")).toMatch(/Pong|misses/);
		expect(await run(dm, s.member, "ip!ping")).toMatch(/Pong|misses/);
		expect(await run(dm, s.member, "notacommandatall")).toContain(
			"not found",
		);

		await expectGrowth(before, {
			"kind dm": { count: 3, guilds: 0 },
			"command dm|ping": { count: 2, guilds: 0 },
			"result dm|ping|ok": { count: 2, guilds: 0 },
			"command dm|unknown": { count: 1, guilds: 0 },
			"result dm|unknown|ok": { count: 1, guilds: 0 },
			"message_content text_command": { count: 0, guilds: 0 },
		});
	});

	it("results: denied (permissions) and unknown commands", async () => {
		const s = setup();
		const before = await settled();
		expect(
			await run(
				s.general,
				s.member,
				`ip!autodelete add 1s channel <#${s.auto.id}>`,
			),
		).toContain("You need permisison");
		expect(await run(s.general, s.member, "ip!notacommandatall")).toContain(
			"not found",
		);

		await expectGrowth(before, {
			"result prefix_default|autodelete add|denied": {
				count: 1,
				guilds: 1,
			},
			"command prefix_default|unknown": { count: 1, guilds: 1 },
			"result prefix_default|unknown|ok": { count: 1, guilds: 1 },
			"unknown_command replied": { count: 1, guilds: 1 },
		});
	});

	it("slash commands (with subcommands), buttons", async () => {
		const s = setup();
		const before = await settled();
		const ping = t.discord.slashCommand(s.general, s.member, "ping");
		expect(
			(await t.discord.waitForInteractionResponse(ping)).data.content,
		).toMatch(/Pong|misses/);
		const setPrefix = t.discord.slashCommand(s.general, s.member, "set", [
			{
				type: 1,
				name: "prefix",
				options: [{ type: 3, name: "to", value: "!!" }],
			},
		]);
		expect(
			(await t.discord.waitForInteractionResponse(setPrefix)).data
				.content,
		).toContain("You need permisison");
		const msg = t.discord.userSends(s.general, s.member, "some message");
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, s.member, "#5#NONE"),
		);
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, s.member, "#0#BOGUS|whatever"),
		);

		await expectGrowth(before, {
			"kind slash": { count: 2, guilds: 1 },
			"kind component": { count: 2, guilds: 1 },
			"command slash|/ping": { count: 1, guilds: 1 },
			"result slash|/ping|ok": { count: 1, guilds: 1 },
			"result slash|/set prefix|denied": { count: 1, guilds: 1 },
			"result component|NONE|ok": { count: 1, guilds: 1 },
			// a custom_id the code doesn't know is never stored as is
			"command component|unknown": { count: 1, guilds: 1 },
		});
	});

	it("distinct guilds per key: several uses in a guild count once", async () => {
		const a = setup();
		const b = setup();
		const before = await settled();
		for (const s of [a, a, a, b]) await run(s.general, s.member, "ip!ping");
		await expectGrowth(before, {
			"command prefix_default|ping": { count: 4, guilds: 2 },
			"kind prefix_default": { count: 4, guilds: 2 },
		});
	});

	it("custom commands are counted by type, never by name", async () => {
		const s = setup();
		const name = "zebra" + Math.random().toString(36).slice(2, 8);
		await run(s.general, s.owner, `ip!command add ${name} hello there`);
		const before = await settled();
		expect(await run(s.general, s.member, `ip!${name}`)).toContain(
			"hello there",
		);

		await expectGrowth(before, {
			"custom_command command": { count: 1, guilds: 1 },
			"command prefix_default|custom_command": { count: 1, guilds: 1 },
			"result prefix_default|custom_command|ok": { count: 1, guilds: 1 },
		});
		expect(
			JSON.stringify(await t.bot.query("select * from usage_daily")),
		).not.toContain(name);
	});

	it("autodelete matches by rule type; content-based rules also count as Message Content use", async () => {
		const s = setup();
		await run(
			s.general,
			s.owner,
			`ip!autodelete add 1s channel <#${s.auto.id}>`,
		);
		await run(s.general, s.owner, "ip!autodelete add 1s prefix !!");
		const before = await settled();
		t.discord.userSends(s.auto, s.member, "hello");
		t.discord.userSends(s.auto, s.member, "hello again");
		t.discord.userSends(s.general, s.member, "!! hi");
		t.discord.userSends(s.general, s.member, "not matching");

		await expectGrowth(before, {
			"autodelete channel": { count: 2, guilds: 1 },
			"autodelete prefix": { count: 1, guilds: 1 },
			"message_content autodelete_prefix": { count: 1, guilds: 1 },
		});
	});

	it("welcome and goodbye messages sent, and guilds using any command", async () => {
		const s = setup();
		const before = await settled();
		await run(
			s.general,
			s.owner,
			`ip!messages set welcome <#${s.general.id}> hi {Mention}`,
		);
		await run(
			s.general,
			s.owner,
			`ip!messages set goodbye <#${s.general.id}> bye {Name}`,
		);
		const newbie = t.discord.makeUser("newbie");
		let start = t.discord.mark();
		s.guild.addMember(newbie);
		await t.discord.waitForBotMessage(s.general, { after: start });
		start = t.discord.mark();
		t.discord.memberLeaves(s.guild, newbie);
		await t.discord.waitForBotMessage(s.general, { after: start });
		await expectGrowth(before, {
			"member_message welcome": { count: 1, guilds: 1 },
			"member_message goodbye": { count: 1, guilds: 1 },
			// two commands, one guild (`kind` rows count a guild once per kind)
			"active any": { count: 2, guilds: 1 },
		});
	});

	it("message tools: the right-click menu, its buttons, the Write button and modals", async () => {
		const s = setup();
		await run(s.general, s.owner, "ip!sendmsg");
		const prompt = t.discord.botMessagesIn(s.general).at(-1)!;
		const before = await settled();
		const menu = t.discord.messageCommand(prompt, s.owner, "interpunct");
		const buttons = (
			(await t.discord.waitForInteractionResponse(menu)).data
				.components as { components: { custom_id: string }[] }[]
		).flatMap((r) => r.components);
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(prompt, s.owner, buttons[0]!.custom_id),
		);
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(prompt, s.owner, "SENDMSG"),
		);
		await t.discord.waitForInteractionResponse(
			t.discord.submitModal(s.general, s.owner, "SENDMSG", "hi", prompt),
		);
		await t.discord.waitForInteractionResponse(
			t.discord.slashCommand(s.general, s.owner, "msgs", [
				{ type: 1, name: "send", options: [] },
			]),
		);

		await expectGrowth(before, {
			"kind context_menu": { count: 1, guilds: 1 },
			"result context_menu|interpunct|ok": { count: 1, guilds: 1 },
			"result component|MSGACT|ok": { count: 1, guilds: 1 },
			"result component|SENDMSG|ok": { count: 1, guilds: 1 },
			"result component|modal|ok": { count: 1, guilds: 1 },
			"result slash|/msgs send|ok": { count: 1, guilds: 1 },
		});
	});

	it("rows older than 400 days are deleted", async () => {
		const rows = await t.bot.query<{ day: string }>(
			"select day from usage_daily where metric = 'seed'",
		);
		expect(rows.map((r) => r.day)).toEqual([
			new Date(Date.now() - 390 * 86_400_000).toISOString().slice(0, 10),
		]);
		expect(t.bot.output()).toContain(
			"usage: deleted 1 rows older than 400 days",
		);
	});

	it("rolling 30-day distinct guilds per invocation kind", async () => {
		const rows = await t.bot.query<{ count: number; guilds: number }>(
			"select count, guilds from usage_daily where metric = 'kind_30d' and key = 'prefix_default'",
		);
		expect(rows.length).toBeGreaterThan(0);
		// count: how many of the 30 days this process saw (1: it started today)
		expect(rows.map((r) => Number(r.count))).toEqual(rows.map(() => 1));
		// the tests above used the default prefix in 6 fresh guilds
		expect(
			rows.reduce((n, r) => n + Number(r.guilds), 0),
		).toBeGreaterThanOrEqual(6);
	});

	it("the table holds counts and code-defined names only: no ids, no message content", async () => {
		const s = setup();
		const secret = "zebra-secret-" + Math.random().toString(36).slice(2);
		await run(s.general, s.owner, "ip!autodelete add 1s prefix " + secret);
		await run(s.general, s.owner, `ip!${secret}`);
		await run(s.general, s.owner, `<@${t.discord.botUser.id}> ${secret}`);
		t.discord.userSends(s.general, s.member, secret + " message");
		const before = await settled();
		await run(s.general, s.member, "ip!ping");
		await expectGrowth(before, {
			"result prefix_default|ping|ok": { count: 1, guilds: 1 },
		});

		const rows = await t.bot.query<Record<string, unknown>>(
			"select * from usage_daily",
		);
		const dump = JSON.stringify(rows);
		expect(dump).not.toContain(secret);
		for (const id of [s.guild.id, s.general.id, s.owner.id, s.member.id])
			expect(dump).not.toContain(id);
		expect(Object.keys(rows[0]!).sort()).toEqual([
			"count",
			"day",
			"guilds",
			"key",
			"metric",
			"shard",
		]);
		for (const r of rows) {
			if (r.metric === "seed") continue;
			expect(r.metric).toMatch(
				/^(kind|command|result|active|custom_command|unknown_command|autodelete|message_content|ticket|member_message)(_30d)?$/,
			);
			// command names, kinds, results, rule types, feature names: lowercase words
			// (component handler names are upper case), spaces, `/` and `|` separators
			expect(r.key).toMatch(/^[a-zA-Z0-9_ /|]+$/);
			expect(r.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		}
	});
});
