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

	it("deprecated aliases still point at the new commands", async () => {
		const s = setup();
		expect(await run(s, "ip!settings events welcome"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> Usage: \`ip!messages set welcome <#channel> <message...>\`
			This command requires a channel. Mention a channel by typing # and selecting a channel, or use the channel ID.

			More info\\: - Channel Arg: \`ip!help /arg/channel\` — Using Channels in Commands
			> Command Help: <https://interpunct.info/help/messages/set-welcome>
			> Error Details: <https://interpunct.info/arg/channel/not-found>",
			]
		`);
	});
});
