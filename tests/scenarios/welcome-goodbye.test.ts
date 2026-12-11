import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { Perm } from "../harness/fake-discord";

describe("welcome / goodbye messages", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const config = guild.addChannel("config");
		const welcome = guild.addChannel("welcome");
		t.discord.deliverGuild(guild);
		return { guild, config, welcome, owner: guild.owner };
	}

	async function run(
		s: ReturnType<typeof setup>,
		cmd: string,
		user = s.owner,
	) {
		const start = t.discord.mark();
		t.discord.userSends(s.config, user, cmd);
		// warnings come first; the command ends with its success or error reply
		await t.discord.waitForBotMessage(s.config, {
			after: start,
			match: /^(?!<@\d+>, <:warning:)/,
		});
		// and nothing after it
		await new Promise((r) => setTimeout(r, 150));
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === "POST /channels/:channel_id/messages" &&
					c.params.channel_id === s.config.id,
			)
			.map((c) => t.discord.redact(c.body.content));
	}

	it("welcome: set, then a joining member is greeted with {Mention} and {Name} filled in", async () => {
		const s = setup();
		expect(
			await run(
				s,
				`ip!messages set welcome <#${s.welcome.id}> Welcome {Mention} ({Name})!`,
			),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:success:<id>> Welcome message set. Here is an example of what might be sent to <#<channel:welcome>> when someone joins:

			Welcome <@<user:bot>> (inter·punct)!",
			]
		`);

		const start = t.discord.mark();
		const newbie = t.discord.makeUser("newbie");
		s.guild.addMember(newbie);
		const greet = await t.discord.waitForBotMessage(s.welcome, {
			after: start,
		});
		expect(t.discord.redact(greet.body.content)).toMatchInlineSnapshot(
			`"Welcome <@<user:newbie>> (newbie)!"`,
		);
		// only the joining member is pinged
		expect(t.discord.redact(greet.body.allowed_mentions)).toEqual({
			parse: [],
			users: ["<user:newbie>"],
			roles: [],
		});
	});

	it("welcome: a name can't add pings; mentions set by someone with Mention Everyone still ping", async () => {
		t.discord.allowPings(); // the @everyone and role pings are intended here
		const s = setup();
		const role = s.guild.addRole("newcomers");
		const join = async (name: string) => {
			const start = t.discord.mark();
			s.guild.addMember(t.discord.makeUser(name));
			const greet = await t.discord.waitForBotMessage(s.welcome, {
				after: start,
			});
			return t.discord.redact(
				greet.body.content +
					" " +
					JSON.stringify(greet.body.allowed_mentions),
			);
		};
		await run(
			s,
			`ip!messages set welcome <#${s.welcome.id}> Welcome {Mention} ({Name})! <@&${role.id}> say hi`,
		);
		expect(await join("@everyone")).toMatchInlineSnapshot(
			`"Welcome <@<user:@everyone>> (@every​one)! <@&<role:newcomers>> say hi {"parse":[],"users":["<user:@everyone>"],"roles":["<role:newcomers>"]}"`,
		);
		await run(
			s,
			`ip!messages set welcome <#${s.welcome.id}> @here {Name} joined`,
		);
		expect(await join("someone")).toMatchInlineSnapshot(
			`"@here someone joined {"parse":["everyone"],"users":[],"roles":[]}"`,
		);
	});

	it("welcome: warns when the message has no {Mention}/{Name}", async () => {
		const s = setup();
		expect(
			await run(
				s,
				`ip!messages set welcome <#${s.welcome.id}> hello there`,
			),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:warning:<id>> To include the username or mention the user who joined, put \`{Mention}\` or \`{Name}\` in your message.",
			  "<@<user:owner>>, <:success:<id>> Welcome message set. Here is an example of what might be sent to <#<channel:welcome>> when someone joins:

			hello there",
			]
		`);
	});

	it("welcome: strips mentions for people without Mention Everyone", async () => {
		const s = setup();
		const mod = t.discord.makeUser("mod");
		const modRole = s.guild.addRole("mod", Perm.ManageGuild);
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [modRole]);
		expect(
			await run(
				s,
				`ip!messages set welcome <#${s.welcome.id}> hi {Mention} @everyone see <#${s.config.id}>`,
				mod,
			),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:mod>>, <:warning:<id>> To include arbitrary mentions in the welcome message, you must have permission to MENTION_EVERYONE.",
			  "<@<user:mod>>, <:success:<id>> Welcome message set. Here is an example of what might be sent to <#<channel:welcome>> when someone joins:

			hi <@<user:bot>>  see",
			]
		`);
	});

	it("welcome/goodbye: nested mentions can't slip past the strip and ping", async () => {
		// stripping "@everyone" out of "@@everyoneeveryone" used to leave "@everyone", and
		// "<<@1>@&role>" a role mention; the bot (with Mention Everyone) then pinged them
		const s = setup();
		const role = s.guild.addRole("staff");
		const mod = t.discord.makeUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		const sneaky = `@@everyoneeveryone @@herehere <<@1>@&${role.id}> hi {Mention}`;
		await run(
			s,
			`ip!messages set welcome <#${s.welcome.id}> ${sneaky}`,
			mod,
		);
		await run(
			s,
			`ip!messages set goodbye <#${s.welcome.id}> ${sneaky}`,
			mod,
		);

		let start = t.discord.mark();
		const newbie = t.discord.makeUser("newbie");
		s.guild.addMember(newbie);
		const greet = await t.discord.waitForBotMessage(s.welcome, {
			after: start,
		});
		expect(
			t.discord.redact([greet.body.content, greet.body.allowed_mentions]),
		).toEqual([
			"hi <@<user:newbie>>",
			{ parse: [], users: ["<user:newbie>"], roles: [] },
		]);
		start = t.discord.mark();
		t.discord.memberLeaves(s.guild, newbie);
		const bye = await t.discord.waitForBotMessage(s.welcome, {
			after: start,
		});
		expect(
			t.discord.redact([bye.body.content, bye.body.allowed_mentions]),
		).toEqual([
			"hi <@<user:newbie>>",
			{ parse: [], users: ["<user:newbie>"], roles: [] },
		]);
	});

	it("welcome: a config stored by the old bot keeps pinging what it mentions", async () => {
		t.discord.allowPings(); // the role ping is the point
		const guild = t.discord.createGuild();
		const welcome = guild.addChannel("welcome");
		const role = guild.addRole("newcomers");
		await t.bot.query(
			"insert into guilds (id, prefix, events) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					userJoin: {
						action: "message",
						message: `Welcome {Mention}! <@&${role.id}> say hi`,
						channel: welcome.id,
					},
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		const newbie = t.discord.makeUser("newbie");
		guild.addMember(newbie);
		const greet = await t.discord.waitForBotMessage(welcome, {
			after: start,
		});
		expect(t.discord.redact(greet.body.allowed_mentions)).toEqual({
			parse: [],
			users: ["<user:newbie>"],
			roles: ["<role:newcomers>"],
		});
	});

	it("welcome/goodbye: the old bot's welcome and goodbye columns post in the system channel", async () => {
		const guild = t.discord.createGuild();
		const system = guild.addChannel("system");
		guild.systemChannelId = system.id;
		await t.bot.query(
			"insert into guilds (id, prefix, welcome, goodbye) values (?, 'ip!', ?, ?)",
			[guild.id, "Hi %s (@s)!", "Bye %s"],
		);
		t.discord.deliverGuild(guild);
		let start = t.discord.mark();
		const newbie = t.discord.makeUser("newbie");
		guild.addMember(newbie);
		const hi = await t.discord.waitForBotMessage(system, { after: start });
		start = t.discord.mark();
		t.discord.memberLeaves(guild, newbie);
		const bye = await t.discord.waitForBotMessage(system, {
			after: start,
		});
		expect(
			[hi, bye].map((m) => [
				t.discord.redact(m.body.content),
				t.discord.redact(m.body.allowed_mentions),
			]),
		).toEqual([
			[
				"Hi newbie (<@<user:newbie>>)!",
				{ parse: [], users: ["<user:newbie>"], roles: [] },
			],
			["Bye newbie", { parse: [], users: [], roles: [] }],
		]);
	});

	it("welcome: remove stops greeting", async () => {
		const s = setup();
		await run(
			s,
			`ip!messages set welcome <#${s.welcome.id}> Welcome {Mention}`,
		);
		expect(await run(s, "ip!messages remove welcome"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:success:<id>> Welcome message removed.",
			]
		`);
		const start = t.discord.mark();
		s.guild.addMember(t.discord.makeUser("newbie"));
		await new Promise((r) => setTimeout(r, 500));
		expect(t.discord.callsSince(start, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	it("welcome: refuses a channel the bot can't send in", async () => {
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
		expect(
			await run(
				s,
				`ip!messages set welcome <#${locked.id}> Welcome {Mention}`,
			),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> I do not have permissions to send messages in <#<channel:locked>>.",
			]
		`);
	});

	it("goodbye: set, then a leaving member is announced", async () => {
		const s = setup();
		const leaver = t.discord.makeUser("leaver");
		s.guild.addMember(leaver);
		expect(
			await run(
				s,
				`ip!messages set goodbye <#${s.welcome.id}> Bye {Name} ({Mention})`,
			),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:success:<id>> Goodbye message set. Here is an example of what might be sent to <#<channel:welcome>> when someone leaves:

			Bye inter·punct (<@<user:bot>>)",
			]
		`);

		const start = t.discord.mark();
		t.discord.memberLeaves(s.guild, leaver);
		const bye = await t.discord.waitForBotMessage(s.welcome, {
			after: start,
		});
		expect(t.discord.redact(bye.body.content)).toMatchInlineSnapshot(
			`"Bye leaver (<@<user:leaver>>)"`,
		);
	});

	it("goodbye: remove", async () => {
		const s = setup();
		await run(s, `ip!messages set goodbye <#${s.welcome.id}> Bye {Name}`);
		expect(await run(s, "ip!messages remove goodbye"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:success:<id>> Goodbye message removed.",
			]
		`);
		const leaver = t.discord.makeUser("leaver");
		s.guild.addMember(leaver);
		const start = t.discord.mark();
		t.discord.memberLeaves(s.guild, leaver);
		await new Promise((r) => setTimeout(r, 500));
		expect(t.discord.callsSince(start, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	it("requires Manage Server", async () => {
		const s = setup();
		const member = t.discord.makeUser("member");
		s.guild.addMember(member);
		expect(
			await run(
				s,
				`ip!messages set welcome <#${s.welcome.id}> hi {Mention}`,
				member,
			),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
			]
		`);
	});

	it("goodbye: warns about a missing {Mention}/{Name} and strips mentions for people without Mention Everyone", async () => {
		const s = setup();
		const mod = t.discord.makeUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		expect(
			await run(
				s,
				`ip!messages set goodbye <#${s.welcome.id}> bye @everyone`,
				mod,
			),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:mod>>, <:warning:<id>> To include arbitrary mentions in the goodbye message, you must have permission to MENTION_EVERYONE.",
			  "<@<user:mod>>, <:warning:<id>> To include the username or mention the user who left, put \`{Mention}\` or \`{Name}\` in your message.",
			  "<@<user:mod>>, <:success:<id>> Goodbye message set. Here is an example of what might be sent to <#<channel:welcome>> when someone leaves:

			bye",
			]
		`);
	});

	it("welcome: a channel that isn't a text channel is refused", async () => {
		const s = setup();
		const voice = s.guild.addChannel("voice", { type: 2 });
		const news = s.guild.addChannel("news", { type: 5 });
		expect(
			await run(s, `ip!messages set welcome <#${voice.id}> hi {Mention}`),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> Cannot send messages in a 2 channel. Please select a text channel.",
			]
		`);
		expect(await run(s, `ip!messages set goodbye <#${news.id}> bye {Name}`))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> Cannot send messages in a 5 channel. Please select a text channel.",
			]
		`);
	});

	it("welcome/goodbye: an empty message is refused", async () => {
		const s = setup();
		expect(await run(s, `ip!messages set welcome <#${s.welcome.id}>`))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> The message is empty. To stop posting one, use \`ip!messages remove welcome\`.",
			]
		`);
		const mod = t.discord.makeUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		expect(
			await run(
				s,
				`ip!messages set goodbye <#${s.welcome.id}> @everyone`,
				mod,
			),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:mod>>, <:warning:<id>> To include arbitrary mentions in the goodbye message, you must have permission to MENTION_EVERYONE.",
			  "<@<user:mod>>, <:error:<id>> The message is empty. To stop posting one, use \`ip!messages remove goodbye\`.",
			]
		`);
		const rows = await t.bot.query<{ events: string | null }>(
			"select events from guilds where id = ?",
			[s.guild.id],
		);
		expect(rows[0]?.events ?? null).toBe(null);
	});

	it("welcome: the channel was deleted since: nothing is sent", async () => {
		const s = setup();
		const gone = s.guild.addChannel("gone");
		await run(s, `ip!messages set welcome <#${gone.id}> hi {Mention}`);
		t.discord.userDeletesChannel(gone);
		const start = t.discord.mark();
		s.guild.addMember(t.discord.makeUser("newbie"));
		await new Promise((r) => setTimeout(r, 400));
		expect(t.discord.callsSince(start, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	it("the manage-bot role may set them; the text commands don't work in DMs", async () => {
		const s = setup();
		const managers = s.guild.addRole("bot managers");
		const helper = t.discord.makeUser("helper");
		s.guild.addMember(helper, [managers]);
		await run(s, `ip!set managebotrole <@&${managers.id}>`);
		expect(await run(s, `ip!messages remove goodbye`, helper))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:helper>>, <:success:<id>> Goodbye message removed.",
			]
		`);
		const dm = t.discord.dmChannelFor(s.owner);
		const start = t.discord.mark();
		t.discord.userSends(dm, s.owner, "ip!messages remove welcome");
		const reply = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> This command cannot be used in a PM"`,
		);
	});

	describe("/msgs user_join and user_leave", () => {
		const opts = (group: string, sub: string, options: unknown[] = []) => [
			{
				type: 2,
				name: group,
				options: [{ type: 1, name: sub, options }],
			},
		];
		async function slash(
			s: ReturnType<typeof setup>,
			user: ReturnType<typeof setup>["owner"],
			options: unknown[],
		) {
			const start = t.discord.mark();
			const ix = t.discord.slashCommand(s.config, user, "msgs", options);
			await t.discord.waitForInteractionResponse(ix);
			// warnings come first: the answer is the callback, its followups and messages
			// in the channel
			await new Promise((r) => setTimeout(r, 200));
			return [
				...t.discord.interactionResponses.get(ix.id)!.map((r) => ({
					kind: r.kind,
					type: r.type,
					flags: r.data?.flags,
					content: t.discord.redact(r.data?.content),
				})),
				...t.discord
					.callsSince(
						start,
						(c) =>
							c.route === "POST /channels/:channel_id/messages" &&
							c.params.channel_id === s.config.id,
					)
					.map((c) => ({
						kind: "channel message",
						content: t.discord.redact(c.body.content),
					})),
			];
		}
		const set = (channel: string, message: string) => [
			{ type: 7, name: "channel", value: channel },
			{ type: 3, name: "message", value: message },
		];

		it("user_join set, then a member joins; user_join off", async () => {
			const s = setup();
			expect(
				await slash(
					s,
					s.owner,
					opts(
						"user_join",
						"set",
						set(s.welcome.id, "Hi {Mention}!"),
					),
				),
			).toMatchInlineSnapshot(`
				[
				  {
				    "content": "<:success:<id>> Welcome message set. Here is an example of what might be sent to <#<channel:welcome>> when someone joins:

				Hi <@<user:bot>>!",
				    "flags": undefined,
				    "kind": "callback",
				    "type": 4,
				  },
				]
			`);
			let start = t.discord.mark();
			const newbie = t.discord.makeUser("newbie");
			s.guild.addMember(newbie);
			const greet = await t.discord.waitForBotMessage(s.welcome, {
				after: start,
			});
			expect(t.discord.redact(greet.body.content)).toBe(
				"Hi <@<user:newbie>>!",
			);
			expect(await slash(s, s.owner, opts("user_join", "off")))
				.toMatchInlineSnapshot(`
				[
				  {
				    "content": "<:success:<id>> Welcome message removed.",
				    "flags": undefined,
				    "kind": "callback",
				    "type": 4,
				  },
				]
			`);
			start = t.discord.mark();
			s.guild.addMember(t.discord.makeUser("second"));
			await new Promise((r) => setTimeout(r, 400));
			expect(
				t.discord.callsSince(start, (c) => c.method !== "GET"),
			).toEqual([]);
		});

		it("user_leave set with warnings; user_leave off", async () => {
			const s = setup();
			expect(
				await slash(
					s,
					s.owner,
					opts(
						"user_leave",
						"set",
						set(s.welcome.id, "someone left"),
					),
				),
			).toMatchInlineSnapshot(`
				[
				  {
				    "content": "<:warning:<id>> To include the username or mention the user who left, put \`{Mention}\` or \`{Name}\` in your message.",
				    "flags": undefined,
				    "kind": "callback",
				    "type": 4,
				  },
				  {
				    "content": "<:success:<id>> Goodbye message set. Here is an example of what might be sent to <#<channel:welcome>> when someone leaves:

				someone left",
				    "flags": undefined,
				    "kind": "followup",
				    "type": undefined,
				  },
				]
			`);
			expect(await slash(s, s.owner, opts("user_leave", "off")))
				.toMatchInlineSnapshot(`
				[
				  {
				    "content": "<:success:<id>> Goodbye message removed.",
				    "flags": undefined,
				    "kind": "callback",
				    "type": 4,
				  },
				]
			`);
		});

		it("needs Manage Server; a channel the bot can't send in is refused", async () => {
			const s = setup();
			const member = t.discord.makeUser("member");
			s.guild.addMember(member);
			expect(
				await slash(
					s,
					member,
					opts("user_join", "set", set(s.welcome.id, "hi")),
				),
			).toMatchInlineSnapshot(`
				[
				  {
				    "content": "<:error:<id>> You need permisison to \`Manage Server\` to use this command",
				    "flags": 64,
				    "kind": "callback",
				    "type": 4,
				  },
				]
			`);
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
			expect(
				await slash(
					s,
					s.owner,
					opts("user_leave", "set", set(locked.id, "bye {Name}")),
				),
			).toMatchInlineSnapshot(`
				[
				  {
				    "content": "<:error:<id>> I do not have permissions to send messages in <#<channel:locked>>.",
				    "flags": 64,
				    "kind": "callback",
				    "type": 4,
				  },
				]
			`);
		});
	});

	it("deprecated aliases still point at the new commands", async () => {
		const s = setup();
		expect(await run(s, "ip!settings events welcome"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Usage: \`ip!messages set welcome <channel> <message>\`
				I need a channel he​re. Type # and pick the channel, or use its ID.

				More info\\: - Channels: \`ip!help /arg/channel\` — Give a channel by mentioning it or by its ID.
				> Command Help: <https://interpunct.info/help/messages/set-welcome>
				> Error Details: <https://interpunct.info/arg/channel/not-found>",
				]
			`);
	});
});
