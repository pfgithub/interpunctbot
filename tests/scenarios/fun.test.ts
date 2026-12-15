// The fun commands' replies: their answers, argument errors, DMs, fun turned off, what
// each raw send allows to ping, and the joke commands' fixed answers.
import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import type { FakeChannel, FakeUser } from "../harness/fake-discord";
import { ROUTES, sleep, str } from "../harness/helpers";
import { textOf } from "../harness/layout";

const EPHEMERAL = 1 << 6;
const stableTimes = (s: string) =>
	s.replace(/<t:\d+(:\w)?>/g, (_m, f) => `<t:TIME${f ?? ""}>`);

describe("fun commands", () => {
	const t = useBot();

	/**
	 * A guild with #general and a member. `prefix` and `fun: false` are stored before the
	 * guild is delivered (they are set in /settings → General, settings*.test.ts).
	 */
	async function setup(opts: { prefix?: string; fun?: false } = {}) {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		if (opts.prefix !== undefined || opts.fun === false)
			await t.bot.query(
				"insert into guilds (id, prefix, fun_enabled) values (?, ?, ?)",
				[guild.id, opts.prefix ?? "ip!", opts.fun !== false],
			);
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	/** The bot's messages in the channel after `cmd`: content, and what it may ping. */
	async function sends(
		channel: FakeChannel,
		user: FakeUser,
		cmd: string,
		settle = 150,
	) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		await t.discord.waitForBotMessage(channel, { after: start });
		await sleep(settle);
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === ROUTES.postMessage &&
					c.params.channel === channel.id,
			)
			.map((c) => t.discord.redact(c.body));
	}

	async function run(
		channel: FakeChannel,
		user: FakeUser,
		cmd: string,
		settle = 150,
	): Promise<string[]> {
		return (await sends(channel, user, cmd, settle)).map(textOf);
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
				str("when", "1h"),
				str("message", "x"),
			]),
		);
		expect(
			stableTimes(t.discord.redact(remind.data.content)),
		).toMatchInlineSnapshot(`"Reminder set for <t:TIME> (<t:TIME:R>)"`);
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
		const stats = (await run(dm, s.member, "ip!stats", 400))[0]!;
		expect(stats.split("\n").map((l) => l.replace(/\d[\d,.:hms]*/g, "N")))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, **Statistics**:",
				  "> **Servers**: N total, N on this shard. Serving about N users.",
				  "> **Uptime**: N",
				  "> **Handled in**: N",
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

	it("award pads by the member's server nickname, or the username", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member).nick = "a much longer nickname";
		t.discord.deliverGuild(guild);
		// someone Discord knows, from another server
		const elsewhere = t.discord.createGuild();
		const outsider = t.discord.makeUser("outsider");
		elsewhere.addMember(outsider);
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
				  "<@<user:member>>, \\*ᵃ\\* \\_ᵇ\\_ \\\`ᶜ\\\`",
				]
			`);
		expect(await run(s.general, s.member, "ip!small *a* <@&1>"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, \\*ᴀ\\* \\<@&1\\>",
				]
			`);
		expect(await run(s.general, s.member, "ip!color *red*"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, Color #\\*red\\*: https://dummyimage.com/300x300/%23\\*red\\*/fff&text=%23\\*red\\*",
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
		expect(
			needle.startsWith("<@<user:member>>, Find the needle (|):\n"),
		).toBe(true);
		const hay = needle.split("\n")[1]!;
		expect(hay.match(/\|\| \|\|/g)).toHaveLength(189);
		expect(hay.match(/\|\|\|\|\|/g)).toHaveLength(1);
		expect(hay.length).toBe(190 * 5);

		const wrap = (await run(s.general, s.member, "ip!bubblewrap"))[0]!;
		const [head, ...rows] = wrap.split("\n");
		expect(head).toBe("<@<user:member>>, \u200b");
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
		expect(board.split("\n")).toHaveLength(16);
		expect(board.split("\n").at(-1)).toMatch(
			/^\*\*13\*\*x\*\*15\*\* \| theme: \*\*emojis\*\* \| difficulty: \*\*medium\*\* \(15%\) \| \d+ mines $/,
		);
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
				(r) => r.replace(/^(<@<user:member>>, )\d+$/, "$1N"),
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
			stableTimes(t.discord.redact(confirm.body.content)),
		).toMatchInlineSnapshot(
			`"<@<user:member>>, <:success:0> Reminder set for <t:TIME> (<t:TIME:R>)"`,
		);
		const dm = t.discord.dmChannelFor(s.member);
		const sent = await t.discord.waitForBotMessage(dm, {
			after: start,
			timeout: 5000,
		});
		expect(t.discord.redact(sent.body.content)).toMatchInlineSnapshot(`
			"Reminder: https://discord.com/channels/<guild:test guild>/<channel:general>/<id>
			> drink water
			> and stretch"
		`);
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
		expect(sent2.body.content).toMatch(/^Reminder: \S+\n> $/);
	});

	it("userinfo on someone who isn't in the server: no join date", async () => {
		const s = await setup();
		const elsewhere = t.discord.createGuild();
		const outsider = t.discord.makeUser("outsider");
		elsewhere.addMember(outsider);
		t.discord.deliverGuild(elsewhere);
		const reply = (
			await run(s.general, s.member, `ip!userinfo <@${outsider.id}>`)
		)[0]!;
		expect(reply.replace(/<t:\d+(:R)?>/g, "<t:…$1>"))
			.toMatchInlineSnapshot(`
				"<@<user:member>>, Info about <@<user:outsider>>
				Joined discord <t:…:R> <t:…>"
			`);
	});

	it("minesweeper one square high or wide", async () => {
		const s = await setup();
		const [high] = await run(
			s.general,
			s.member,
			"ip!minesweeper 30x1 0% numbers",
		);
		expect(high).toMatchInlineSnapshot(`
			">  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \`  \` \` 
			**25**x**1** | theme: **numbers** | difficulty: **custom** (0%) | 0 mines "
		`);
		expect(await run(s.general, s.member, "ip!minesweeper 1x2 0% numbers"))
			.toMatchInlineSnapshot(`
			[
			  ">  \` \` 
			>  \` \` 
			**1**x**2** | theme: **numbers** | difficulty: **custom** (0%) | 0 mines ",
			]
		`);
	});

	it("botdev, notdev and cube name the server's prefix", async () => {
		const s = await setup({ prefix: "!" });
		expect(await run(s.general, s.member, "!botdev"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> Command \`botdev\` not found, type \`!notdev\` for a list of commands.",
				]
			`);
		expect(await run(s.general, s.member, "!notdev"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> Command \`notdev\` not found, type \`!botdev\` for a list of commands.",
				]
			`);
		expect(await run(s.general, s.member, "!cube")).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, https://i.imgur.com/HXoUOPN.png

			> For more info on making cubes, !tutorial cube",
			]
		`);
	});

	it("members: several roles with one name, and a role id", async () => {
		const s = await setup();
		const a = s.guild.addRole("twin");
		const b = s.guild.addRole("twin");
		s.guild.addMember(t.discord.makeUser("x"), [a]);
		s.guild.addMember(t.discord.makeUser("y"), [a, b]);
		expect(await run(s.general, s.member, "ip!members twin"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, This server has 2 members with the role @twin (40.0%)
				This server has 1 members with the role @twin (20.0%)",
				]
			`);
		expect(await run(s.general, s.member, `ip!members ${b.id}`))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, This server has 1 members with the role @twin (20.0%)",
				]
			`);
		expect(await run(s.general, s.member, "ip!members @twin"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, This server has 2 members with the role @twin (40.0%)
				This server has 1 members with the role @twin (20.0%)",
				]
			`);
	});

	it("KNOWN BUG: members counts one member as '1 members'", async () => {
		const s = await setup();
		const one = s.guild.addRole("one");
		s.guild.addMember(t.discord.makeUser("x"), [one]);
		expect(await run(s.general, s.member, "ip!members one")).toEqual([
			"<@<user:member>>, This server has 1 members with the role @one (25.0%)",
		]);
	});

	it("members: @everyone is every member", async () => {
		const s = await setup();
		s.guild.addMember(t.discord.makeUser("x"));
		expect(await run(s.general, s.member, "ip!members @everyone"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, This server has 4 members with the role @@every​one (100%)",
				]
			`);
		expect(await run(s.general, s.member, `ip!members ${s.guild.id}`))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, This server has 4 members with the role @@every​one (100%)",
				]
			`);
	});

	it("/remindme: confirmation only for you, payload", async () => {
		const s = await setup();
		const r = await t.discord.waitForInteractionResponse(
			t.discord.slashCommand(s.general, s.member, "remindme", [
				str("when", "2h"),
				str("message", "x"),
			]),
		);
		expect(r.data.flags).toBe(EPHEMERAL);
		expect(t.discord.redact({ ...r.data, content: "" }))
			.toMatchInlineSnapshot(`
				{
				  "allowed_mentions": {
				    "parse": [],
				    "roles": [],
				    "users": [],
				  },
				  "components": [],
				  "content": "",
				  "flags": 64,
				}
			`);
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
				  "<@<user:member>>, ᴴᵉˡˡᵒ ᵂᵒʳˡᵈ",
				]
			`);
		expect(await run(s.general, s.member, "ip!small Hello World"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, Hᴇʟʟᴏ Wᴏʀʟᴅ",
				]
			`);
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
			  "<@<user:member>>, 
			**=============== 🏅 =================**
			                         Congratulations <@<user:owner>>,
			               You have been granted the award:
			                                 **best owner**
			            for all your dedication and hard work!
			**===================================**",
			]
		`);
	});

	it("color", async () => {
		const s = await setup();
		expect(await run(s.general, s.member, "ip!color #ff8800"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, Color #ff8800: https://dummyimage.com/300x300/%23ff8800/fff&text=%23ff8800",
				]
			`);
	});

	it("cube / snek / botdev / play / accept all", async () => {
		const s = await setup();
		expect(await run(s.general, s.member, "ip!cube")).toMatchSnapshot();
		expect(await run(s.general, s.member, "ip!snek")).toMatchSnapshot();
		expect(await run(s.general, s.member, "ip!botdev")).toMatchSnapshot();
		expect(
			await run(s.general, s.member, "ip!play never gonna give you up"),
		).toMatchSnapshot();
		expect(
			await run(s.general, s.member, "ip!accept all"),
		).toMatchSnapshot();
	});
});
