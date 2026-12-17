// Feature-usage counters (src/observability/command-usage.ts, table usage_daily): counts by command ×
// invocation kind × result, distinct guilds per key, and never any content or ids.
//
// The bot flushes every FLUSH_MS here (INTERPUNCT_USAGE_FLUSH_SECONDS; 5 minutes in
// production), so rows appear on the flush timer. Tests share the bot and its table:
// each one uses fresh guilds and checks how the totals changed.

import { buttonsOf } from "../harness/layout";
import { describe, expect, it } from "vitest";
import { storedDeleteRule } from "../harness/features/autodelete";
import { useBot } from "../harness/bot";
import { type FakeChannel, type FakeUser } from "../../sim/fake-discord";
import { ownGet } from "../../src/lib/safekeys";
import { replyTo } from "../harness/conversation";
import { sleep } from "../../src/lib/sleep";
import { waitForBot } from "../../sim/fake-discord/waiting";

/** How often the bot writes the counters here. */
const FLUSH_MS = 50;

type Totals = Record<string, { count: number; guilds: number }>;

describe("usage counters", () => {
	const t = useBot({
		env: { INTERPUNCT_USAGE_FLUSH_SECONDS: String(FLUSH_MS / 1000) },
		async beforeStart(query) {
			// retention: rows older than 400 days are deleted
			const row = (day: string) =>
				query(
					"insert into usage_daily (day, process, metric, key, count, guilds) values (?, 3, 'seed', 'x', 1, 1)",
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

	/**
	 * A guild; `settings` are columns of its row (JSON for the JSON ones), stored before
	 * it's delivered, as the panels that set them store them.
	 */
	async function setup(
		settings: (s: { auto: FakeChannel; general: FakeChannel }) => {
			[column: string]: unknown;
		} = () => ({}),
	) {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const auto = guild.addChannel("auto");
		const member = guild.addUser("member");
		const set = settings({ auto, general });
		const row = Object.entries({ prefix: "ip!", ...set });
		if (Object.keys(set).length)
			await t.bot.query(
				`insert into guilds (id, ${row.map(([k]) => k).join(", ")}) values (?, ${row.map(() => "?").join(", ")})`,
				[
					guild.id,
					...row.map(([, v]) =>
						typeof v === "string" ? v : JSON.stringify(v),
					),
				],
			);
		t.discord.deliverGuild(guild);
		return { guild, general, auto, member, owner: guild.owner };
	}

	const run = (channel: FakeChannel, user: FakeUser, text: string) =>
		replyTo(t.discord, channel, user, text);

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
	 * The totals once everything done so far has been flushed: the bot has finished what it
	 * was handling (so its counts are recorded), then the totals stayed the same over a few
	 * flushes. Take this as the baseline before the actions a test counts.
	 */
	async function settled(): Promise<Totals> {
		await waitForBot(t.discord);
		let last = "";
		for (;;) {
			await sleep(FLUSH_MS * 2);
			const now = await totals();
			if (JSON.stringify(now) === last) return now;
			last = JSON.stringify(now);
		}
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
			await sleep(FLUSH_MS / 2);
			now = await totals();
		}
		expect(growth(now)).toEqual(expected);
	}

	it("text commands by invocation kind: default prefix, mention, custom prefix", async () => {
		const s = await setup();
		// a server whose prefix was changed in /settings
		const custom = await setup(() => ({ prefix: "$" }));
		const before = await settled();
		// ping replies "Pong!" or "*misses*"
		expect(await run(s.general, s.owner, "ip!ping")).toMatch(/Pong|misses/);
		expect(
			await run(s.general, s.owner, `<@${t.discord.botUser.id}> ping`),
		).toMatch(/Pong|misses/);
		expect(await run(custom.general, custom.owner, "$ping")).toMatch(
			/Pong|misses/,
		);

		await expectGrowth(before, {
			"kind prefix_default": { count: 1, guilds: 1 },
			"kind mention": { count: 1, guilds: 1 },
			"kind prefix_custom": { count: 1, guilds: 1 },
			"command prefix_default|ping": { count: 1, guilds: 1 },
			"command mention|ping": { count: 1, guilds: 1 },
			"command prefix_custom|ping": { count: 1, guilds: 1 },
			"result prefix_default|ping|ok": { count: 1, guilds: 1 },
			"result mention|ping|ok": { count: 1, guilds: 1 },
			"result prefix_custom|ping|ok": { count: 1, guilds: 1 },
			// prefix commands need the Message Content intent; mentions don't
			"message_content text_command": { count: 2, guilds: 2 },
		});
	});

	it("text commands in DMs: kind dm, no guild, no Message Content use", async () => {
		const s = await setup();
		const dm = t.discord.dmChannelFor(s.member);
		const before = await settled();
		expect(await run(dm, s.member, "ping")).toMatch(/Pong|misses/);
		expect(await run(dm, s.member, "ip!ping")).toMatch(/Pong|misses/);
		expect(await run(dm, s.member, "notacommandatall")).toContain(
			"I don't know the command",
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
		const s = await setup();
		const before = await settled();
		expect(await run(s.general, s.member, "ip!autodelete")).toContain(
			"You need the **Manage Server** permission",
		);
		expect(await run(s.general, s.member, "ip!notacommandatall")).toContain(
			"I don't know the command",
		);

		await expectGrowth(before, {
			"result prefix_default|autodelete|denied": {
				count: 1,
				guilds: 1,
			},
			"command prefix_default|unknown": { count: 1, guilds: 1 },
			"result prefix_default|unknown|ok": { count: 1, guilds: 1 },
			"unknown_command replied": { count: 1, guilds: 1 },
		});
	});

	it("slash commands (with subcommands), buttons", async () => {
		const s = await setup();
		const before = await settled();
		const ping = t.discord.slashCommand(s.general, s.member, "ping");
		expect(
			(await t.discord.waitForInteractionResponse(ping)).data.content,
		).toMatch(/Pong|misses/);
		const settings = t.discord.slashCommand(
			s.general,
			s.member,
			"settings",
		);
		expect(
			(await t.discord.waitForInteractionResponse(settings)).data.content,
		).toContain("You need the **Manage Server** permission");
		// an inert panel button, and one of a kind this version doesn't know
		const old = t.discord.botMessageWith(s.general, [
			"#5#NONE",
			"#0#BOGUS|whatever",
		]);
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(old, s.member, "#5#NONE"),
		);
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(old, s.member, "#0#BOGUS|whatever"),
		);

		await expectGrowth(before, {
			"kind slash": { count: 2, guilds: 1 },
			"kind component": { count: 2, guilds: 1 },
			"command slash|/ping": { count: 1, guilds: 1 },
			"result slash|/ping|ok": { count: 1, guilds: 1 },
			"result slash|/settings|denied": { count: 1, guilds: 1 },
			"result component|NONE|ok": { count: 1, guilds: 1 },
			// a custom_id the code doesn't know is never stored as is
			"command component|unknown": { count: 1, guilds: 1 },
		});
	});

	it("distinct guilds per key: several uses in a guild count once", async () => {
		const a = await setup();
		const b = await setup();
		const before = await settled();
		for (const s of [a, a, a, b]) await run(s.general, s.member, "ip!ping");
		await expectGrowth(before, {
			"command prefix_default|ping": { count: 4, guilds: 2 },
			"kind prefix_default": { count: 4, guilds: 2 },
		});
	});

	it("custom commands are counted by type, never by name", async () => {
		// a name no other row could hold by chance
		const name = "zebrakqx";
		// a saved reply, as /command stores it
		const s = await setup(() => ({
			custom_commands: {
				[name]: { type: "reply", text: "hello there" },
			},
		}));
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

	it("autodelete matches by what the rule deletes; content-based rules also count as Message Content use", async () => {
		// a rule for a channel and one for a prefix, as the autodelete panel stores them
		const s = await setup(({ auto }) => ({
			autodelete: {
				rules: [
					storedDeleteRule(1, 1000, { channels: [auto.id] }),
					storedDeleteRule(2, 1000, {
						messages: { type: "prefix", prefixes: ["!!"] },
					}),
				],
				nextId: 3,
			},
		}));
		const before = await settled();
		t.discord.userSends(s.auto, s.member, "hello");
		t.discord.userSends(s.auto, s.member, "hello again");
		t.discord.userSends(s.general, s.member, "!! hi");
		t.discord.userSends(s.general, s.member, "not matching");

		await expectGrowth(before, {
			"autodelete all": { count: 2, guilds: 1 },
			"autodelete prefix": { count: 1, guilds: 1 },
			"message_content autodelete_prefix": { count: 1, guilds: 1 },
		});
	});

	it("welcome and goodbye messages sent, and guilds using any command", async () => {
		// welcome and goodbye messages, as /msgs setup stores them
		const s = await setup(({ general }) => ({
			member_messages: {
				welcome: {
					message: "hi {Mention}",
					channel: general.id,
				},
				goodbye: {
					message: "bye {Name}",
					channel: general.id,
				},
			},
		}));
		const before = await settled();
		await run(s.general, s.owner, "ip!ping");
		await run(s.general, s.owner, "ip!ping");
		const newbie = t.discord.createUser("newbie");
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
		const s = await setup();
		await run(s.general, s.owner, "ip!send");
		const prompt = t.discord.botMessagesIn(s.general).at(-1)!;
		const before = await settled();
		const menu = t.discord.messageCommand(prompt, s.owner, "interpunct");
		const buttons = buttonsOf(
			(await t.discord.waitForInteractionResponse(menu)).data,
		);
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(
				t.discord.replyMessage(menu),
				s.owner,
				buttons[0]!.custom_id!,
			),
		);
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(prompt, s.owner, "#0#SENDMSG"),
		);
		await t.discord.waitForInteractionResponse(
			t.discord.submitModal(s.general, s.owner, "SENDMSG", "hi", prompt),
		);
		await t.discord.waitForInteractionResponse(
			t.discord.slashCommand(s.general, s.owner, "send", []),
		);

		await expectGrowth(before, {
			"kind context_menu": { count: 1, guilds: 1 },
			"result context_menu|interpunct|ok": { count: 1, guilds: 1 },
			"result component|MSGACT|ok": { count: 1, guilds: 1 },
			"result component|SENDMSG|ok": { count: 1, guilds: 1 },
			"result component|modal|ok": { count: 1, guilds: 1 },
			"result slash|/send|ok": { count: 1, guilds: 1 },
		});
	});

	it("rows older than 400 days are deleted", async () => {
		// the purge at startup
		await t.bot.waitForEvent({ event: "usagePurged" });
		const rows = await t.bot.query<{ day: string }>(
			"select day from usage_daily where metric = 'seed'",
		);
		expect(rows.map((r) => r.day)).toEqual([
			new Date(Date.now() - 390 * 86_400_000).toISOString().slice(0, 10),
		]);
	});

	it("rolling 30-day distinct guilds per invocation kind", async () => {
		const rolling = () =>
			t.bot.query<{ count: number; guilds: number }>(
				"select count, guilds from usage_daily where metric = 'kind_30d' and key = 'prefix_default'",
			);
		const guildsIn = (rows: { guilds: number }[]) =>
			rows.reduce((n, r) => n + Number(r.guilds), 0);
		const before = guildsIn(await rolling());
		// the default prefix in 3 fresh guilds
		for (let i = 0; i < 3; i++) {
			const s = await setup();
			await run(s.general, s.member, "ip!ping");
		}
		const deadline = Date.now() + 8000;
		let rows = await rolling();
		while (Date.now() < deadline && guildsIn(rows) < before + 3) {
			await sleep(FLUSH_MS / 2);
			rows = await rolling();
		}
		expect(guildsIn(rows)).toBeGreaterThanOrEqual(before + 3);
		// count: how many of the 30 days this process saw (1: it started today)
		expect(rows.map((r) => Number(r.count))).toEqual(rows.map(() => 1));
	});

	it("the table holds counts and code-defined names only: no ids, no message content", async () => {
		const s = await setup();
		const secret = "zebra-secret-usage-7qk2";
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
			"process",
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

	/** Makes the database refuse (or accept again) the 30-day rows: a flush fails after its counts. */
	async function refuseRollingRows(refuse: boolean): Promise<void> {
		const pg = !!process.env.TEST_PG_URL;
		if (!refuse) {
			await t.bot.query(
				pg
					? "drop trigger refuse_rolling on usage_daily"
					: "drop trigger refuse_rolling",
			);
			return;
		}
		if (pg) {
			await t.bot.query(
				"create or replace function refuse_rolling() returns trigger language plpgsql as $$ begin if new.metric like '%\\_30d' then raise exception 'rolling rows refused'; end if; return new; end $$",
			);
			await t.bot.query(
				"create trigger refuse_rolling before insert on usage_daily for each row execute function refuse_rolling()",
			);
		} else
			await t.bot.query(
				"create trigger refuse_rolling before insert on usage_daily when new.metric like '%_30d' begin select raise(abort, 'rolling rows refused'); end",
			);
	}

	it("a flush that fails writes nothing: its counts are written once, by the next", async () => {
		t.bot.allowErrorLogs(); // the failed flushes
		const s = await setup();
		const before = await settled();
		await refuseRollingRows(true);
		try {
			expect(await run(s.general, s.owner, "ip!ping")).toMatch(
				/Pong|misses/,
			);
			// several flushes (one every FLUSH_MS) write the counts, then fail on the
			// 30-day rows
			await waitForBot(t.discord);
			await sleep(FLUSH_MS * 6);
		} finally {
			await refuseRollingRows(false);
		}
		await expectGrowth(before, {
			"command prefix_default|ping": { count: 1, guilds: 1 },
		});
	});
});
