// The fun commands' replies: their answers, argument errors, DMs, fun turned off, what
// each raw send allows to ping, and the joke commands' fixed answers.
import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import type { FakeChannel, FakeUser } from "../../sim/fake-discord";
import { postsAnswering } from "../harness/conversation";
import { stringOption } from "../harness/slash-options";
import {
	buttonsOf,
	idByLabelOrName,
	idOf,
	labelRows,
	textOf,
} from "../harness/layout";
import { sleep } from "../../src/lib/sleep";
import { ROUTES } from "../../sim/fake-discord/route-names";

const EPHEMERAL = 1 << 6;
const COMPONENTS_V2 = 1 << 15;
const stableTimes = (s: string) =>
	s.replace(/<t:\d+(:\w)?>/g, (_m, f) => `<t:TIME${f ?? ""}>`);

/** The media in a layout's galleries: their URLs and alt text. */
function galleryOf(body: { components?: unknown }) {
	const found: { url: string; description?: string }[] = [];
	const walk = (c: unknown): void => {
		if (!c || typeof c !== "object") return;
		const o = c as {
			type?: number;
			items?: { media: { url: string }; description?: string }[];
			components?: unknown[];
		};
		if (o.type === 12)
			for (const i of o.items ?? [])
				found.push({
					url: i.media.url,
					...(i.description === undefined
						? {}
						: { description: i.description }),
				});
		for (const k of o.components ?? []) walk(k);
	};
	for (const c of (body.components as unknown[] | undefined) ?? []) walk(c);
	return found;
}

describe("fun commands", () => {
	const t = useBot({
		// timers 10× faster: a reminder set for 1 s comes after 0.1 s
		timerScale: 10,
	});

	/**
	 * A guild with #general and a member, delivered. `prefix` and `fun: false` are stored
	 * before the guild is delivered (they are set in /settings → General, settings*.test.ts).
	 */
	async function setup(
		opts: { prefix?: string; fun?: false; deliver?: false } = {},
	) {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		if (opts.prefix !== undefined || opts.fun === false)
			await t.bot.query(
				"insert into guilds (id, prefix, fun_enabled) values (?, ?, ?)",
				[guild.id, opts.prefix ?? "ip!", opts.fun !== false],
			);
		// `deliver: false`: the test adds to the guild first and delivers it itself
		if (opts.deliver !== false) t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	/** The bot's messages in the channel after `cmd`: content, and what it may ping. */
	async function sends(channel: FakeChannel, user: FakeUser, cmd: string) {
		return (await postsAnswering(t.discord, channel, user, cmd)).map((c) =>
			t.discord.redact(c.body),
		);
	}

	async function run(
		channel: FakeChannel,
		user: FakeUser,
		cmd: string,
	): Promise<string[]> {
		return (await sends(channel, user, cmd)).map(textOf);
	}

	it("every text command refuses when fun is off; /ping too, /remindme doesn't", async () => {
		const s = await setup({ fun: false });
		// the refusal links /settings once the bot has read the commands' ids
		await t.bot.waitForEvent({ event: "slashIdsRead" });
		const replies: Record<string, string[]> = {};
		for (const cmd of [
			"ping",
			"pong",
			"needle",
			"bubblewrap",
			`award <@${s.owner.id}> best`,
			"botdev",
			"notdev",
			"load done",
			"time",
			"color #fff",
			"play a song",
			"accept all",
			"tiny a",
			"small a",
			"vdb",
			"inspirobot",
			"cube",
			"snek",
			"members",
			`userinfo <@${s.owner.id}>`,
			"stats",
			"minesweeper",
			"eval 1 + 1",
			"remindme 1h x",
		])
			replies[t.discord.redact(cmd)] = await run(
				s.general,
				s.member,
				"ip!" + cmd,
			);
		expect(replies).toMatchSnapshot();

		const ping = await t.discord.waitForInteractionResponse(
			t.discord.slashCommand(s.general, s.member, "ping"),
		);
		expect(t.discord.redact(ping.data)).toMatchInlineSnapshot(`
			{
			  "allowed_mentions": {
			    "parse": [],
			    "roles": [],
			    "users": [],
			  },
			  "components": [],
			  "content": "<:error:0> Fun commands and games are turned off on this server. A server admin can turn them on in </settings:<id>> → General.",
			  "flags": 64,
			}
		`);
		const remind = await t.discord.waitForInteractionResponse(
			t.discord.slashCommand(s.general, s.member, "remindme", [
				stringOption("when", "1h"),
				stringOption("message", "x"),
			]),
		);
		expect(
			stableTimes(textOf(t.discord.redact(remind.data))),
		).toMatchInlineSnapshot(
			`"⏰ You'll get a DM <t:TIME:R>, on <t:TIME:f>."`,
		);
	});

	it("in DMs", async () => {
		const s = await setup();
		const dm = t.discord.dmChannelFor(s.member);
		const replies: Record<string, string[]> = {};
		for (const cmd of [
			"ping",
			"pong",
			`award <@${s.owner.id}> best`,
			"botdev",
			"time",
			"tiny a",
			"cube",
			"members",
			`userinfo <@${s.owner.id}>`,
			"minesweeper 2x2",
			"remindme 1h x",
			"remindme",
		])
			replies[t.discord.redact(cmd)] = (
				await run(dm, s.member, "ip!" + cmd)
			).map((r) =>
				// ping and pong miss one time in ten
				stableTimes(r).replace(
					/Pong!|Ping!|\\\*misses\\\*/,
					"(the answer or a miss)",
				),
			);
		expect(replies).toMatchSnapshot();
		const stats = (await run(dm, s.member, "ip!stats"))[0]!;
		expect(stats.split("\n").map((l) => l.replace(/\d[\d,.:hms]*/g, "N")))
			.toMatchInlineSnapshot(`
				[
				  "## Statistics",
				  "**Servers**: N total, N on this shard. Serving about N users.",
				  "**Uptime**: N",
				  "**Handled in**: N",
				]
			`);
	});

	it("argument errors", async () => {
		const s = await setup();
		const replies: Record<string, string[]> = {};
		for (const cmd of [
			"award",
			`award <@${s.owner.id}>`,
			"award nobody best",
			"color",
			"play",
			"tiny",
			"small",
			"userinfo",
			"userinfo nobody",
			"members nosuchrole",
			"minesweeper huge",
			"remindme",
			"remindme soon x",
			"time ET",
			// words after a command that takes none
			"ping now",
			"cube x",
			"stats now",
			"accept all now",
		])
			replies[t.discord.redact(cmd)] = await run(
				s.general,
				s.member,
				"ip!" + cmd,
			);
		expect(replies).toMatchSnapshot();
	});

	it("what the raw sends allow to ping", async () => {
		const s = await setup();
		const who = `<@${s.owner.id}>`;
		expect(
			(await sends(s.general, s.member, `ip!play ${who}`)).map(
				(b: { allowed_mentions?: unknown }) => b.allowed_mentions,
			),
		).toMatchInlineSnapshot(`
			[
			  {
			    "parse": [],
			    "roles": [],
			    "users": [],
			  },
			]
		`);
		expect(
			(await sends(s.general, s.member, `ip!vdb ${who}`)).map(
				(b: { allowed_mentions?: unknown }) => b.allowed_mentions,
			),
		).toMatchInlineSnapshot(`
			[
			  {
			    "parse": [],
			    "roles": [],
			    "users": [],
			  },
			]
		`);
		expect(
			(await sends(s.general, s.member, "ip!minesweeper 2x2")).map(
				(b: { allowed_mentions?: unknown }) => b.allowed_mentions,
			),
		).toMatchInlineSnapshot(`
			[
			  {
			    "parse": [],
			    "roles": [],
			    "users": [],
			  },
			]
		`);
		expect(
			await sends(s.general, s.member, `ip!award ${who} you`),
		).toMatchSnapshot();
	});

	it("award names the member, in the server or not", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member).nick = "a much longer nickname";
		t.discord.deliverGuild(guild);
		// someone Discord knows, from another server
		const elsewhere = t.discord.createGuild();
		const outsider = elsewhere.addUser("outsider");
		t.discord.deliverGuild(elsewhere);
		expect(
			await run(general, guild.owner, `ip!award <@${member.id}> best`),
		).toMatchSnapshot();
		expect(
			await run(general, guild.owner, `ip!award <@${outsider.id}> best`),
		).toMatchSnapshot();
	});

	it("tiny, small and color escape markdown", async () => {
		const s = await setup();
		expect(await run(s.general, s.member, "ip!tiny *a* _b_ `c`"))
			.toMatchInlineSnapshot(`
				[
				  "\\*ᵃ\\* \\_ᵇ\\_ \\\`ᶜ\\\`",
				]
			`);
		expect(await run(s.general, s.member, "ip!small *a* <@&1>"))
			.toMatchInlineSnapshot(`
				[
				  "\\*ᴀ\\* \\<@&1\\>",
				]
			`);
		expect(await run(s.general, s.member, "ip!color *red*"))
			.toMatchInlineSnapshot(`
				[
				  "<:error:0> \\*red\\* isn't a hex color. Give one like #ff8800 or #f80.",
				]
			`);
	});

	it("vdb: no command, help, quit, unknown", async () => {
		const s = await setup();
		const last = async (cmd: string) =>
			(await run(s.general, s.member, cmd))[0]!.split("\n").slice(-4);
		expect(await last("ip!vdb")).toMatchInlineSnapshot(`
			[
			  "For help, type "help".",
			  "Type "apropos word" to search for commands related to "word".",
			  "(vdb) |",
			  "\`\`\`",
			]
		`);
		expect(await last("ip!vdb help")).toMatchInlineSnapshot(`
			[
			  "(vdb) help",
			  "Uh oh! VDB debugging mode is not enabled. Help is not enabled.",
			  "(vdb) quit",
			  "\`\`\`",
			]
		`);
		expect(await last("ip!vdb quit")).toMatchInlineSnapshot(`
			[
			  "(vdb) quit",
			  "",
			  "(vdb) quit",
			  "\`\`\`",
			]
		`);
		expect(await last("ip!vdb run *it*")).toMatchInlineSnapshot(`
			[
			  "(vdb) run \\*it\\*",
			  "Undefined command: "run \\*it\\*". Try "help".",
			  "(vdb) quit",
			  "\`\`\`",
			]
		`);
	});

	it("needle and bubblewrap: one needle, one Pöp", async () => {
		const s = await setup();
		const needle = (await run(s.general, s.member, "ip!needle"))[0]!;
		expect(needle.startsWith("Find the needle (|):\n")).toBe(true);
		const hay = needle.split("\n")[1]!;
		expect(hay.match(/\|\| \|\|/g)).toHaveLength(189);
		expect(hay.match(/\|\|\|\|\|/g)).toHaveLength(1);
		// 190 spoilers of five characters, a zero-width space between each two
		expect(hay.length).toBe(190 * 5 + 189);

		const wrap = (await run(s.general, s.member, "ip!bubblewrap"))[0]!;
		const [head, ...rows] = wrap.split("\n");
		expect(head).toBe("\u200b");
		expect(rows).toHaveLength(10);
		for (const row of rows) expect(row.split(" ")).toHaveLength(8);
		expect(wrap.match(/\|\|Pöp\|\|/g)).toHaveLength(1);
		expect(wrap.match(/\|\|Pop\|\|/g)).toHaveLength(79);
	});

	it("minesweeper: options, sizes, themes", async () => {
		const s = await setup();
		const out: Record<string, string[]> = {};
		for (const cmd of [
			"3x3 0%",
			"3x3 100% numbers",
			"3x3 100% flag",
			"3x3 100% group",
			"2x2 customemojis",
			"2x2 easy",
			"2x2 ultra numbers",
			"30x2 0% numbers",
		])
			out[cmd] = await run(s.general, s.member, "ip!minesweeper " + cmd);
		expect(out).toMatchSnapshot();
		const board = (await run(s.general, s.member, "ip!minesweeper"))[0]!;
		const [heading, about, ...rows] = board.split("\n");
		expect(heading).toBe("### 💣 Minesweeper");
		expect(about).toMatch(/^-# 13×15 · medium \(15% mines\) · \d+ mines$/);
		expect(rows).toHaveLength(15);
	});

	it("eval knows a few inputs", async () => {
		const s = await setup();
		const out: Record<string, string[]> = {};
		for (const cmd of [
			"`1 + 1`",
			"client.guilds.cache.size",
			"client.token",
			"process.exit()",
		])
			out[cmd] = (await run(s.general, s.member, "ip!eval " + cmd)).map(
				// the servers this bot process has
				(r) => r.replace(/^\d+$/, "N"),
			);
		expect(out).toMatchSnapshot();
	});

	it("eval message.reply: replies to the message, then edits its first answer", async () => {
		const s = await setup();
		const start = t.discord.mark();
		const msg = t.discord.userSends(
			s.general,
			s.member,
			'ip!eval message.reply("hi <@&1> @everyone")',
		);
		await t.discord.waitForCall((c) => c.method === "PATCH", {
			after: start,
		});
		const calls = t.discord
			.callsSince(start, (c) => c.method !== "GET")
			.map((c) => ({
				route: c.route,
				body: t.discord.redact({
					...c.body,
					content: c.body.content?.replace(
						/createdAt: [^,]*,/,
						"createdAt: DATE,",
					),
				}),
				refersToCommand:
					c.body.message_reference?.message_id === msg.id,
			}));
		expect(calls).toMatchSnapshot();
	});

	it("remindme (text): confirmation, then a DM linking the message", async () => {
		const s = await setup();
		const start = t.discord.mark();
		t.discord.userSends(
			s.general,
			s.member,
			"ip!remindme 1s drink water\nand stretch",
		);
		const confirm = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		expect(
			stableTimes(textOf(t.discord.redact(confirm.body))),
		).toMatchInlineSnapshot(
			`"⏰ You'll get a DM <t:TIME:R>, on <t:TIME:f>."`,
		);
		const dm = t.discord.dmChannelFor(s.member);
		const sent = await t.discord.waitForBotMessage(dm, {
			after: start,
			timeout: 5000,
		});
		expect(stableTimes(textOf(t.discord.redact(sent.body))))
			.toMatchInlineSnapshot(`
				"## ⏰ Reminder
				> drink water
				> and stretch
				-# You set it <t:TIME:R> in <#<channel:general>>."
			`);
		expect(JSON.stringify(sent.body.components)).toContain(
			`"url":"https://discord.com/channels/${s.guild.id}/${s.general.id}/`,
		);
		expect(sent.body.allowed_mentions).toEqual({
			parse: [],
			users: [],
			roles: [],
		});

		// without a message
		const start2 = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!remindme 1s");
		const sent2 = await t.discord.waitForBotMessage(dm, {
			after: start2,
			timeout: 5000,
		});
		expect(textOf(sent2.body)).toMatch(
			/^## ⏰ Reminder\n-# \(no message\)\n-# You set it/,
		);
	});

	it("Apps → Remind me about this: a form asks when and a note; the DM links the message", async () => {
		const s = await setup();
		const question = t.discord.userSends(
			s.general,
			s.owner,
			"Who's bringing snacks?\nAsk again later",
		);
		const apps = async () =>
			await t.discord.waitForInteractionResponse(
				t.discord.messageCommand(
					question,
					s.member,
					"Remind me about this",
				),
			);
		const form = await apps();
		expect(form.type).toBe(9);
		const submit = async (
			when: string,
			note: string,
			preset: string | null = null,
		) =>
			await t.discord.waitForInteractionResponse(
				t.discord.submitLabelledModal(
					s.general,
					s.member,
					form.data.custom_id,
					{
						preset: { type: 21, value: preset },
						when: { type: 4, value: when },
						note: { type: 4, value: note },
					},
				),
			);
		const refused = await submit("soon", "");
		expect(t.discord.redact(textOf(refused.data))).toMatchInlineSnapshot(
			`"<:warning:0> \`soon\` isn't a time from now. Give a number and a unit, like \`10m\`, \`2h\` or \`1d 12h\`."`,
		);
		// neither a choice nor a typed time
		const none = await submit("", "");
		expect(t.discord.redact(textOf(none.data))).toMatchInlineSnapshot(
			`"<:warning:0> Pick when, or type a time from now like \`10m\`, \`2h\` or \`1d 12h\`."`,
		);
		// a choice alone: in an hour
		const before = Date.now();
		const preset = await submit("", "", "1h");
		const due = Number(/<t:(\d+):R>/.exec(textOf(preset.data))?.[1]);
		expect(due * 1000).toBeGreaterThanOrEqual(before + 3_600_000 - 1000);
		expect(due * 1000).toBeLessThanOrEqual(Date.now() + 3_600_000 + 1000);
		const start = t.discord.mark();
		const confirm = await submit("1s", "");
		expect(confirm.data.flags & 64).toBe(64);
		expect(
			stableTimes(t.discord.redact(textOf(confirm.data))),
		).toMatchInlineSnapshot(
			`"⏰ You'll get a DM <t:TIME:R>, on <t:TIME:f>."`,
		);
		const dm = t.discord.dmChannelFor(s.member);
		const sent = await t.discord.waitForBotMessage(dm, {
			after: start,
			timeout: 5000,
		});
		// no note: the message's first line
		expect(stableTimes(textOf(t.discord.redact(sent.body))))
			.toMatchInlineSnapshot(`
			"## ⏰ Reminder
			> Who's bringing snacks?
			-# You set it <t:TIME:R> in <#<channel:general>>."
		`);
		expect(JSON.stringify(sent.body.components)).toContain(
			`"url":"https://discord.com/channels/${s.guild.id}/${s.general.id}/${question.id}"`,
		);
		expect(JSON.stringify(sent.body.components)).toContain(
			"Go to the message",
		);
	});

	describe("Cancel reminder", () => {
		/** `user` sets a reminder with the text form; its confirmation message. */
		async function setReminder(
			s: Awaited<ReturnType<typeof setup>>,
			when: string,
		) {
			const start = t.discord.mark();
			t.discord.userSends(
				s.general,
				s.member,
				`ip!remindme ${when} stretch`,
			);
			await t.discord.waitForBotMessage(s.general, { after: start });
			return t.discord.botMessagesIn(s.general).at(-1)!;
		}
		const press = (
			msg: Awaited<ReturnType<typeof setReminder>>,
			user: FakeUser,
		) =>
			t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					msg,
					user,
					idByLabelOrName(msg, "Cancel reminder"),
				),
			);

		it("the setter cancels it: no DM comes", async () => {
			const s = await setup();
			// 0.5 s at this timerScale: time enough to press Cancel first
			const confirm = await setReminder(s, "5s");
			const r = await press(confirm, s.member);
			expect(textOf(r.data)).toMatchInlineSnapshot(
				`"Reminder canceled. It won't be sent."`,
			);
			const pending = await t.bot.query(
				"select key from timed_events where key like ? and completed = 0",
				[`REMINDME:${s.member.id}:%`],
			);
			expect(pending).toEqual([]);
			// outlasts the reminder's 5 s (0.5 s at this timerScale, counted from before the press)
			await sleep(700);
			expect(
				t.discord.botMessagesIn(t.discord.dmChannelFor(s.member)),
			).toEqual([]);
		});

		it("Undo after Cancel reminder brings it back, due when it was", async () => {
			const s = await setup();
			const confirm = await setReminder(s, "2h");
			const keyAndDue = async () =>
				await t.bot.query(
					"select key, due_at from timed_events where key like ? and completed = 0",
					[`REMINDME:${s.member.id}:%`],
				);
			const set = await keyAndDue();
			const canceled = await press(confirm, s.member);
			expect(buttonsOf(canceled.data).map((b) => b.label)).toEqual([
				"Undo",
			]);
			expect(await keyAndDue()).toEqual([]);
			const undone = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(confirm, s.member, idOf(confirm, "Undo")),
			);
			expect(
				stableTimes(t.discord.redact(textOf(undone.data))),
			).toMatchInlineSnapshot(
				`"⏰ You'll get a DM <t:TIME:R>, on <t:TIME:f>."`,
			);
			expect(await keyAndDue()).toEqual(set);
		});

		it("only the setter can cancel it", async () => {
			const s = await setup();
			const confirm = await setReminder(s, "2h");
			const r = await press(confirm, s.owner);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> Only <@<user:member>> can cancel this reminder."`,
			);
			const pending = await t.bot.query(
				"select key from timed_events where key like ? and completed = 0",
				[`REMINDME:${s.member.id}:%`],
			);
			expect(pending).toHaveLength(1);
		});

		it("after the reminder was sent, says so", async () => {
			const s = await setup();
			const confirm = await setReminder(s, "1s");
			await t.discord.waitForBotMessage(
				t.discord.dmChannelFor(s.member),
				{
					timeout: 5000,
				},
			);
			const r = await press(confirm, s.member);
			expect(textOf(r.data)).toMatchInlineSnapshot(
				`"-# This reminder was sent already."`,
			);
		});
	});

	describe("reminders", () => {
		const pendingKeys = async (prefix: string) =>
			(
				await t.bot.query<{ key: string }>(
					"select key from timed_events where key like ? and completed = 0 order by due_at",
					[prefix + "%"],
				)
			).map((r) => r.key);

		it("/reminders lists the member's waiting reminders here, soonest first; Cancel takes one off", async () => {
			const s = await setup();
			const empty = await t.discord.waitForInteractionResponse(
				t.discord.slashCommand(s.general, s.member, "reminders"),
			);
			expect(t.discord.redact(textOf(empty.data))).toBe(
				"You have no reminders waiting in this server. To set one, use </remindme:<id>>.",
			);
			for (const [when, what] of [
				["2h", "stretch"],
				["1h", "drink water\nand more"],
			] as const)
				await t.discord.waitForInteractionResponse(
					t.discord.slashCommand(s.general, s.member, "remindme", [
						stringOption("when", when),
						stringOption("message", what),
					]),
				);
			// someone else's isn't listed
			await t.discord.waitForInteractionResponse(
				t.discord.slashCommand(s.general, s.owner, "remindme", [
					stringOption("when", "1h"),
					stringOption("message", "owner's"),
				]),
			);
			const listIx = t.discord.slashCommand(
				s.general,
				s.member,
				"reminders",
			);
			const list = await t.discord.waitForInteractionResponse(listIx);
			expect(list.data.flags).toBe(EPHEMERAL | COMPONENTS_V2);
			expect(stableTimes(textOf(t.discord.redact(list.data))))
				.toMatchInlineSnapshot(`
					"## ⏰ Your reminders here · 2
					<t:TIME:R>, on <t:TIME:f>
					> drink water…
					<t:TIME:R>, on <t:TIME:f>
					> stretch"
				`);
			const listed = t.discord.replyMessage(listIx);
			const ix = t.discord.clickButton(
				listed,
				s.member,
				idByLabelOrName(listed, "Cancel"),
			);
			const after = await t.discord.waitForInteractionResponse(ix);
			expect(stableTimes(textOf(t.discord.redact(after.data))))
				.toMatchInlineSnapshot(`
					"## ⏰ Your reminders here · 1
					<t:TIME:R>, on <t:TIME:f>
					> stretch"
				`);
			expect(await pendingKeys(`REMINDME:${s.member.id}:`)).toHaveLength(
				1,
			);
		});

		it("/reminders shows five at a time, with Previous and Next", async () => {
			const s = await setup();
			for (let i = 1; i <= 7; i++)
				await t.discord.waitForInteractionResponse(
					t.discord.slashCommand(s.general, s.member, "remindme", [
						stringOption("when", `${i}h`),
						stringOption("message", `number ${i}`),
					]),
				);
			const listIx = t.discord.slashCommand(
				s.general,
				s.member,
				"reminders",
			);
			const list = await t.discord.waitForInteractionResponse(listIx);
			const quoted = (body: Parameters<typeof textOf>[0]) =>
				textOf(body).match(/^> .*$/gm) ?? [];
			expect(quoted(list.data)).toEqual([
				"> number 1",
				"> number 2",
				"> number 3",
				"> number 4",
				"> number 5",
			]);
			expect(textOf(list.data)).toMatch(/^## ⏰ Your reminders here · 7/);
			expect(labelRows(list.data).at(-1)).toBe(
				"Previous(off) | Page 1 of 2(off) | Next",
			);
			const listed = t.discord.replyMessage(listIx);
			const next = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(listed, s.member, idOf(listed, "Next")),
			);
			expect(quoted(next.data)).toEqual(["> number 6", "> number 7"]);
			// Cancel on the second page shows that page again
			const cancel = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					listed,
					s.member,
					idByLabelOrName(listed, "Cancel"),
				),
			);
			expect(quoted(cancel.data)).toEqual(["> number 7"]);
		});

		it("/remindme's time suggestions say how long from now", async () => {
			const s = await setup();
			const start = t.discord.mark();
			t.discord.autocomplete(s.general, s.member, "remindme", [
				{ type: 3, name: "when", value: "2h", focused: true },
			]);
			const call = await t.discord.waitForCall(
				(c) => c.route === ROUTES.callback,
				{ after: start },
			);
			expect(
				(call.body.data.choices as { name: string }[]).map(
					(c) => c.name,
				),
			).toMatchInlineSnapshot(`
				[
				  "2h → in 2 hours",
				  "2h 10sec → in 2 hours, 10 seconds",
				  "2h 3min → in 2 hours, 3 minutes",
				  "2h 2hr → in 4 hours",
				]
			`);
		});

		it("the DM's snooze buttons send it again later, once", async () => {
			const s = await setup();
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "ip!remindme 1s stretch");
			const dm = t.discord.dmChannelFor(s.member);
			const sent = await t.discord.waitForBotMessage(dm, {
				after: start,
				timeout: 5000,
			});
			expect(
				JSON.stringify(sent.body.components).match(/"label":"[^"]+"/g),
			).toEqual([
				'"label":"Go to the message"',
				'"label":"Snooze 10 min"',
				'"label":"Snooze 1 hour"',
				'"label":"Snooze 1 day"',
			]);
			// the copy for its buttons waits a day
			await vi.waitFor(async () =>
				expect(
					await pendingKeys(`REMINDSNOOZE:${s.member.id}:`),
				).toHaveLength(1),
			);
			const msg = t.discord.botMessagesIn(dm).at(-1)!;
			// as a second client still shows it, with its buttons
			const older = t.discord.olderRender(msg);
			const press = (label: string, shown = msg) =>
				t.discord.waitForInteractionResponse(
					t.discord.clickButton(
						shown,
						s.member,
						idByLabelOrName(shown, label),
					),
				);
			const snoozed = await press("Snooze 1 hour");
			expect(stableTimes(textOf(t.discord.redact(snoozed.data))))
				.toMatchInlineSnapshot(`
					"## ⏰ Reminder
					> stretch
					-# You set it <t:TIME:R> in <#<channel:general>>.
					-# Snoozed. It comes again <t:TIME:R>, on <t:TIME:f>."
				`);
			expect(await pendingKeys(`REMINDSNOOZE:${s.member.id}:`)).toEqual(
				[],
			);
			expect(await pendingKeys(`REMINDME:${s.member.id}:`)).toHaveLength(
				1,
			);
			const again = await press("Snooze 10 min", older);
			expect(textOf(again.data)).toMatchInlineSnapshot(
				`"<:error:0> This reminder can't be snoozed anymore. Its buttons work once, for a day after it comes. To be reminded again, set a new one."`,
			);
		});
	});

	it("color refuses what isn't a hex color; play points games to /play", async () => {
		const s = await setup();
		expect(await run(s.general, s.member, "ip!color orange"))
			.toMatchInlineSnapshot(`
				[
				  "<:error:0> orange isn't a hex color. Give one like #ff8800 or #f80.",
				]
			`);
		expect(await run(s.general, s.member, "ip!color #f80"))
			.toMatchInlineSnapshot(`
				[
				  "## #ff8800
				Red 255 · green 136 · blue 0",
				]
			`);
		// the name of a game the bot has is a pointer to /play, not a song
		expect(await run(s.general, s.member, "ip!play tictactoe"))
			.toMatchInlineSnapshot(`
				[
				  "To play a game, use </play:<id>>. To pretend to play a song, give its name: \`ip!play never gonna give you up\`",
				]
			`);
	});

	it("minesweeper: a board too long for one message is refused with a size that fits; /minesweeper suggests options", async () => {
		const s = await setup();
		// the size it suggests depends on how many mines the board got
		const [refused] = await run(
			s.general,
			s.member,
			"ip!minesweeper 25x25 customemojis",
		);
		expect(refused).toMatch(
			/^<:error:0> That board doesn't fit in one message\. Try (\d+)x\1 or smaller\.$/,
		);
		const start = t.discord.mark();
		t.discord.autocomplete(s.general, s.member, "minesweeper", [
			{ type: 3, name: "options", value: "10x10 fl", focused: true },
		]);
		const call = await t.discord.waitForCall(
			(c) => c.route === ROUTES.callback,
			{ after: start },
		);
		expect(
			(call.body.data.choices as { name: string }[]).map((c) => c.name),
		).toMatchInlineSnapshot(`
			[
			  "10x10 flag",
			]
		`);
	});

	it("Apps → User info on a member: the same card, only for you", async () => {
		const s = await setup();
		const r = await t.discord.waitForInteractionResponse(
			t.discord.userCommand(s.general, s.owner, s.member, "User info"),
		);
		expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
		expect(
			t.discord
				.redact(textOf(r.data))
				.replace(/<t:\d+(:[RD])?>/g, "<t:…$1>"),
		).toMatchInlineSnapshot(`
			"## Info about <@<user:owner>>
			Joined Discord <t:…:R> · <t:…:D>
			Joined this server <t:…:R> · <t:…:D>"
		`);
	});

	it("userinfo on someone who isn't in the server: no join date", async () => {
		const s = await setup();
		const elsewhere = t.discord.createGuild();
		const outsider = elsewhere.addUser("outsider");
		t.discord.deliverGuild(elsewhere);
		const reply = (
			await run(s.general, s.member, `ip!userinfo <@${outsider.id}>`)
		)[0]!;
		expect(reply.replace(/<t:\d+(:[RD])?>/g, "<t:…$1>"))
			.toMatchInlineSnapshot(`
				"## Info about <@<user:outsider>>
				Joined Discord <t:…:R> · <t:…:D>
				-# Not a member of this server."
			`);
	});

	it("/minesweeper: the difficulty and the theme are choices; New board posts another like it", async () => {
		const s = await setup();
		// the heading's two lines; how many mines is random
		const heading = (body: Parameters<typeof textOf>[0]) =>
			textOf(body)
				.replace(/\d+ mines?\b/, "N mines")
				.split("\n")
				.slice(0, 2);
		const ix = t.discord.slashCommand(s.general, s.member, "minesweeper", [
			stringOption("difficulty", "easy"),
			stringOption("theme", "numbers"),
			stringOption("options", "4x3"),
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(heading(r.data)).toEqual([
			"### 💣 Minesweeper",
			"-# 4×3 · easy (5% mines) · N mines · numbers theme",
		]);
		const board = t.discord.replyMessage(ix);
		const again = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(board, s.owner, idOf(board, "New board")),
		);
		expect(heading(again.data)).toEqual([
			"### 💣 Minesweeper",
			"-# 4×3 · easy (5% mines) · N mines · numbers theme",
		]);
		// a new message, not the old board changed
		expect(again.type).toBe(4);
	});

	it("minesweeper one square high or wide", async () => {
		const s = await setup();
		const [high] = await run(
			s.general,
			s.member,
			"ip!minesweeper 30x1 0% numbers",
		);
		expect(high).toMatchInlineSnapshot(`
			"### 💣 Minesweeper
			-# 25×1 · 0% mines · 0 mines · numbers theme
			 \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` ​ \` \` "
		`);
		expect(await run(s.general, s.member, "ip!minesweeper 1x2 0% numbers"))
			.toMatchInlineSnapshot(`
				[
				  "### 💣 Minesweeper
				-# 1×2 · 0% mines · 0 mines · numbers theme
				 \` \` 
				 \` \` ",
				]
			`);
	});

	it("minesweeper names each difficulty in the heading", async () => {
		const s = await setup();
		const headings: string[] = [];
		for (const difficulty of ["hard", "veryhard", "epic"]) {
			const [board = ""] = await run(
				s.general,
				s.member,
				`ip!minesweeper 4x4 ${difficulty}`,
			);
			// how many mines is random
			headings.push(
				board.split("\n")[1]!.replace(/\d+ mines?$/, "N mines"),
			);
		}
		expect(headings).toMatchInlineSnapshot(`
			[
			  "-# 4×4 · hard (20% mines) · N mines",
			  "-# 4×4 · very hard (25% mines) · N mines",
			  "-# 4×4 · epic (30% mines) · N mines",
			]
		`);
	});

	it("botdev and notdev name the server's prefix", async () => {
		const s = await setup({ prefix: "!" });
		expect(await run(s.general, s.member, "!botdev"))
			.toMatchInlineSnapshot(`
				[
				  "<:error:0> Command \`botdev\` not found, type \`!notdev\` for a list of commands.",
				]
			`);
		expect(await run(s.general, s.member, "!notdev"))
			.toMatchInlineSnapshot(`
				[
				  "<:error:0> Command \`notdev\` not found, type \`!botdev\` for a list of commands.",
				]
			`);
	});

	it("cube: the picture with its alt text, and a link to the tutorial", async () => {
		const s = await setup();
		const [body] = await sends(s.general, s.member, "ip!cube");
		expect(galleryOf(body)).toEqual([
			{
				url: "https://i.imgur.com/HXoUOPN.png",
				description: "A cube rendered in Blender",
			},
		]);
		expect(buttonsOf(body).map((b) => [b.label, b.url])).toEqual([
			[
				"Making a cube in Blender",
				"https://interpunct.info/help/tutorial/cube",
			],
		]);
	});

	it("members: several roles with one name, and a role id", async () => {
		const s = await setup();
		const a = s.guild.addRole("twin");
		const b = s.guild.addRole("twin");
		s.guild.addMember(t.discord.createUser("x"), [a]);
		s.guild.addMember(t.discord.createUser("y"), [a, b]);
		expect(await run(s.general, s.member, "ip!members twin"))
			.toMatchInlineSnapshot(`
				[
				  "This server has 2 members with the role @twin (40.0%).
				This server has 1 member with the role @twin (20.0%).",
				]
			`);
		expect(await run(s.general, s.member, `ip!members ${b.id}`))
			.toMatchInlineSnapshot(`
				[
				  "This server has 1 member with the role @twin (20.0%).",
				]
			`);
		expect(await run(s.general, s.member, "ip!members @twin"))
			.toMatchInlineSnapshot(`
				[
				  "This server has 2 members with the role @twin (40.0%).
				This server has 1 member with the role @twin (20.0%).",
				]
			`);
	});

	it("members counts one member as '1 member'", async () => {
		const s = await setup();
		const one = s.guild.addRole("one");
		s.guild.addMember(t.discord.createUser("x"), [one]);
		expect(await run(s.general, s.member, "ip!members one")).toEqual([
			"This server has 1 member with the role @one (25.0%).",
		]);
	});

	it("members: @everyone is every member", async () => {
		const s = await setup();
		s.guild.addMember(t.discord.createUser("x"));
		expect(await run(s.general, s.member, "ip!members @everyone"))
			.toMatchInlineSnapshot(`
				[
				  "This server has 4 members with the role @every​one (100%).",
				]
			`);
		expect(await run(s.general, s.member, `ip!members ${s.guild.id}`))
			.toMatchInlineSnapshot(`
				[
				  "This server has 4 members with the role @every​one (100%).",
				]
			`);
	});

	it("/remindme: confirmation only for you, payload", async () => {
		const s = await setup();
		const r = await t.discord.waitForInteractionResponse(
			t.discord.slashCommand(s.general, s.member, "remindme", [
				stringOption("when", "2h"),
				stringOption("message", "x"),
			]),
		);
		expect(r.data.flags).toBe(EPHEMERAL | COMPONENTS_V2);
		expect(
			stableTimes(textOf(t.discord.redact(r.data))),
		).toMatchInlineSnapshot(
			`"⏰ You'll get a DM <t:TIME:R>, on <t:TIME:f>."`,
		);
		expect(r.data.allowed_mentions).toEqual({
			parse: [],
			users: [],
			roles: [],
		});
	});

	it("help pages", async () => {
		const s = await setup();
		const pages: Record<string, string[]> = {};
		for (const page of [
			"fun",
			"/help/tutorial",
			"/help/tutorial/cube",
			"remindme",
			"ping",
			"minesweeper",
			"members",
			"eval",
		])
			pages[page] = await run(s.general, s.member, "ip!help " + page);
		expect(pages).toMatchSnapshot();
	});
	it("tiny / small", async () => {
		const s = await setup();
		expect(await run(s.general, s.member, "ip!tiny Hello World"))
			.toMatchInlineSnapshot(`
				[
				  "ᴴᵉˡˡᵒ ᵂᵒʳˡᵈ",
				]
			`);
		expect(await run(s.general, s.member, "ip!small Hello World"))
			.toMatchInlineSnapshot(`
				[
				  "Hᴇʟʟᴏ Wᴏʀʟᴅ",
				]
			`);
		// nothing to rewrite: a usage error, not an empty reply
		for (const name of ["tiny", "small"])
			expect((await run(s.general, s.member, "ip!" + name))[0]).toContain(
				"The text is missing.",
			);
	});

	it("award", async () => {
		const s = await setup();
		expect(
			await run(
				s.general,
				s.member,
				`ip!award <@${s.owner.id}> best owner`,
			),
		).toMatchInlineSnapshot(`
			[
			  "## 🏅 Award
			Congratulations <@<user:owner>>, you have been granted the award
			### best owner
			-# for all your dedication and hard work!",
			]
		`);
	});

	it("color", async () => {
		const s = await setup();
		expect(await run(s.general, s.member, "ip!color #ff8800"))
			.toMatchInlineSnapshot(`
				[
				  "## #ff8800
				Red 255 · green 136 · blue 0",
				]
			`);
	});

	it("cube / snek / botdev / play / accept all", async () => {
		const s = await setup();
		expect(await run(s.general, s.member, "ip!snek")).toMatchSnapshot();
		expect(await run(s.general, s.member, "ip!botdev")).toMatchSnapshot();
		expect(
			await run(s.general, s.member, "ip!play never gonna give you up"),
		).toMatchSnapshot();
		expect(
			await run(s.general, s.member, "ip!accept all"),
		).toMatchSnapshot();
	});

	describe("info", () => {
		it("members, with and without a role", async () => {
			const s = await setup({ deliver: false });
			const cool = s.guild.addRole("cool");
			const other = t.discord.createUser("other");
			s.guild.addMember(other, [cool]);
			t.discord.deliverGuild(s.guild);
			// owner, bot, member, other
			expect(await run(s.general, s.member, "ip!members"))
				.toMatchInlineSnapshot(`
					[
					  "This server has 4 members.",
					]
				`);
			expect(await run(s.general, s.member, "ip!members cool"))
				.toMatchInlineSnapshot(`
					[
					  "This server has 1 member with the role @cool (25.0%).",
					]
				`);
			// a member joining after delivery is counted
			s.guild.addMember(t.discord.createUser("late"), [cool]);
			expect(await run(s.general, s.member, `ip!members <@&${cool.id}>`))
				.toMatchInlineSnapshot(`
					[
					  "This server has 2 members with the role @cool (40.0%).",
					]
				`);
		});

		it("userinfo", async () => {
			const s = await setup();
			const [out = ""] = await run(
				s.general,
				s.member,
				`ip!userinfo <@${s.owner.id}>`,
			);
			expect(out.replace(/<t:\d+(:[RD])?>/g, "<t:…$1>"))
				.toMatchInlineSnapshot(`
					"## Info about <@<user:owner>>
					Joined Discord <t:…:R> · <t:…:D>
					Joined this server <t:…:R> · <t:…:D>"
				`);
		});

		it("stats", async () => {
			const s = await setup();
			const start = t.discord.mark();
			const [out = ""] = await run(s.general, s.member, "ip!stats");
			expect(
				out
					.split("\n")
					.map((l: string) => l.replace(/\d[\d,.:hms]*/g, "N")),
			).toMatchInlineSnapshot(`
				[
				  "## Statistics",
				  "**Servers**: N total, N on this shard (id N). Serving about N users.",
				  "**Uptime**: N",
				  "**Handled in**: N",
				]
			`);
			// then edits in how long sending took
			const edit = t.discord.callsSince(
				start,
				(c) => c.method === "PATCH",
			)[0]!;
			expect(textOf(edit.body)).toMatch(
				/\n\*\*Took\*\*: .* to send this message\.$/,
			);
		});

		it("time", async () => {
			const s = await setup();
			const [out] = await run(s.general, s.member, "ip!time");
			expect(out).toMatch(/^<t:\d+:F>$/);
			expect(await run(s.general, s.member, "ip!time ET"))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> Time zones aren't supported yet. Send it without one, and Discord shows the time in each reader's own time zone.",
					]
				`);
		});

		it("vdb / notdev", async () => {
			const s = await setup();
			expect(await run(s.general, s.member, "ip!vdb apropos word"))
				.toMatchInlineSnapshot(`
				[
				  "\`\`\`
				GNU vdb (VDB) 2.4.1
				Copyright (C) 2019 Free Software Foundation, Inc.
				License GPLv3+: GNU GPL version 3 or later <http://gnu.org/licenses/gpl.html>
				This is free software: you are free to change and redistribute it.
				There is NO WARRANTY, to the extent permitted by law.
				Type "show copying" and "show warranty" for details.
				This VDB was configured as "x86_64-pc-btw-i-use-arch".
				Type "show configuration" for configuration details.
				For bug reporting instructions, please see:
				<http://www.gnu.org/software/vdb/bugs/>.
				Find the VDB manual and other documentation resources online at:
				    <http://www.gnu.org/software/vdb/documentation/>.

				For help, type "help".
				Type "apropos word" to search for commands related to "word".
				(vdb) apropos word
				if -- Execute nested commands once IF the conditional expression is non zero.
				while -- Execute nested commands WHILE the conditional expression is non zero.
				x -- Examine memory: x/FMT ADDRESS.
				(vdb) quit
				\`\`\`",
				]
			`);
			expect(await run(s.general, s.member, "ip!notdev"))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> Command \`notdev\` not found, type \`ip!botdev\` for a list of commands.",
					]
				`);
		});
	});

	it("inspirobot posts the generated image", async () => {
		const s = await setup();
		t.discord.external.set("inspirobot.me/api?generate=true", {
			status: 200,
			body: "https://generated.inspirobot.me/a/abc.jpg",
		});
		t.discord.external.set("generated.inspirobot.me/a/abc.jpg", {
			status: 200,
			contentType: "image/jpeg",
			body: "JPEG",
		});
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!inspireme");
		const call = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		// the poster in a gallery, with alt text
		expect(galleryOf(call.body)).toEqual([
			{
				url: "attachment://inspiration.png",
				description: "A random inspirational poster from inspirobot.me",
			},
		]);
		expect(
			call.body._files.map((f: any) => [f.filename, f.content]),
		).toEqual([["inspiration.png", "JPEG"]]);
	});

	// The API's answer is a URL the bot downloads: only an https URL on inspirobot.me, not
	// redirected, and not too large.
	it.each([
		[
			"a URL off inspirobot.me",
			"https://pastebin.com/raw/secret",
			undefined,
		],
		["plain http", "http://generated.inspirobot.me/a/abc.jpg", undefined],
		["not a URL", "/etc/passwd", undefined],
		[
			"a redirect",
			"https://generated.inspirobot.me/a/abc.jpg",
			{
				status: 302,
				body: "",
				headers: { location: "https://pastebin.com/raw/secret" },
			},
		],
		[
			"an image over 8 MiB",
			"https://generated.inspirobot.me/a/abc.jpg",
			{ status: 200, body: "x".repeat(8 * 1024 * 1024 + 1) },
		],
	])("inspirobot refuses %s", async (_case, url, image) => {
		// a refused URL is reported as an internal error
		t.bot.allowErrorLogs();
		const s = await setup();
		t.discord.external.set("inspirobot.me/api?generate=true", {
			status: 200,
			body: url,
		});
		// a host the tests stub, so a download of it would be seen
		t.discord.external.set("pastebin.com/raw/secret", {
			status: 200,
			body: "SECRET",
		});
		if (image)
			t.discord.external.set("generated.inspirobot.me/a/abc.jpg", image);
		const calls = t.discord.externalCalls.length;
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!inspirobot");
		const call = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		expect(call.body.content).toContain(
			"Something went wrong on inter·punct's side",
		);
		expect(call.body._files ?? []).toEqual([]);
		expect(
			t.discord.externalCalls
				.slice(calls)
				.map((c) => c.url)
				.filter((u) => !u.includes("inspirobot.me")),
		).toEqual([]);
	});
});

describe("fun commands, with seeded randomness, and while starting", () => {
	// ctx.random gives the same numbers each run: each server's from the start of the sequence
	const t = useBot({ env: { INTERPUNCT_TEST_RANDOM_SEED: "1" } });

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		return { guild, general, member };
	}

	it("pong misses one time in ten", async () => {
		const s = setup();
		const answers: string[] = [];
		for (let i = 0; i < 4; i++)
			for (const c of await postsAnswering(
				t.discord,
				s.general,
				s.member,
				"ip!pong",
			))
				answers.push(t.discord.redact(textOf(c.body)));
		expect(answers).toMatchInlineSnapshot(`
			[
			  "Ping!",
			  "Ping!",
			  "Ping!",
			  "\\*misses\\*",
			]
		`);
	});

	it("stats while the bot is still waiting for a server after a restart: the uptime is not ready yet", async () => {
		const s = setup();
		// another server is in an outage: after READY the bot waits for it before it's ready
		const waiting = setup();
		t.discord.guildOutage(waiting.guild);
		const identifies = t.discord.identifies.length;
		const restarted = t.bot.restart();
		await vi.waitFor(
			() => expect(t.discord.identifies.length).toBe(identifies + 1),
			{ timeout: 15_000 },
		);
		const [stats = ""] = (
			await postsAnswering(t.discord, s.general, s.member, "ip!stats")
		).map((c) => t.discord.redact(textOf(c.body)));
		expect(stats.split("\n")[2]).toBe("**Uptime**: not ready yet");
		// the server is back: the bot is ready
		waiting.guild.unavailable = false;
		t.discord.botRejoinsGuild(waiting.guild);
		await restarted;
	}, 60_000);
});
