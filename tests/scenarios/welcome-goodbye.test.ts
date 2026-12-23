// Welcome and goodbye messages (src/bot/features/welcome): `ip!welcome` (or /welcome)
// opens a panel with a card for each message; Edit opens a form with a channel picker and
// the text. What's saved is posted when someone joins or leaves, with {Mention} and {Name}
// filled in and only the mentions the setter could make.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { textOf } from "../harness/layout";
import { formValue, Panel } from "../harness/features/panels";
import {
	Perm,
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../../sim/fake-discord";
import { waitForBot } from "../../sim/fake-discord/waiting";

describe("welcome / goodbye messages", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const config = guild.addChannel("config");
		const welcome = guild.addChannel("welcome");
		t.discord.deliverGuild(guild);
		return { guild, config, welcome, owner: guild.owner };
	}
	type S = ReturnType<typeof setup>;

	/** `user` types `ip!welcome` in #config: the panel, or the bot's answer. */
	async function openPanel(s: S, user: FakeUser = s.owner) {
		const start = t.discord.mark();
		t.discord.userSends(s.config, user, "ip!welcome");
		await t.discord.waitForBotMessage(s.config, { after: start });
		return t.discord.botMessagesIn(s.config).at(-1)!;
	}

	/**
	 * `user` opens the panel, presses Edit on the welcome or goodbye card and submits the form
	 * with `channel` (none: no channel chosen) and `text`. Returns the panel's text after it
	 * and the private notes sent with it.
	 */
	async function save(
		s: S,
		which: "welcome" | "goodbye",
		channel: FakeChannel | undefined,
		text: string,
		user: FakeUser = s.owner,
	) {
		const panel = await Panel.open(t.discord, s.config, user, "ip!welcome");
		await panel.press("Edit", { nth: which === "welcome" ? 0 : 1 });
		const responses = await panel.submit({
			Channel: channel ? [channel.id] : [],
			Message: text,
		});
		return {
			panel: t.discord.redact(textOf(panel.message)),
			notes: responses
				.slice(1)
				.map((r) => t.discord.redact(textOf(r.data ?? {}))),
		};
	}

	/** A member joins; the welcome message posted in `channel`. */
	async function join(s: S, channel: FakeChannel, name = "newbie") {
		const start = t.discord.mark();
		const user = t.discord.createUser(name);
		s.guild.addMember(user);
		const greet = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		return { user, greet };
	}

	/** Whatever `act` does, the bot sends nothing. */
	async function nothingSent(act: () => void) {
		const start = t.discord.mark();
		act();
		await waitForBot(t.discord);
		expect(t.discord.callsSince(start, (c) => c.method !== "GET")).toEqual(
			[],
		);
	}

	it("welcome: set, then a joining member is greeted with {Mention} and {Name} filled in", async () => {
		const s = setup();
		expect(
			await save(s, "welcome", s.welcome, "Welcome {Mention} ({Name})!"),
		).toMatchInlineSnapshot(`
			{
			  "notes": [],
			  "panel": "## 👋 Welcome and goodbye
			-# A message posted when someone joins the server, and another when someone leaves.
			👋 Welcome · <#<channel:welcome>>
			-# Welcome <@<user:bot>> \\(inter·punct\\)!
			🚪 Goodbye · Not set up
			-# Nothing is posted when someone leaves.",
			}
		`);

		const { greet } = await join(s, s.welcome);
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
		const greeting = async (name: string) => {
			const { greet } = await join(s, s.welcome, name);
			return t.discord.redact(
				greet.body.content +
					" " +
					JSON.stringify(greet.body.allowed_mentions),
			);
		};
		await save(
			s,
			"welcome",
			s.welcome,
			`Welcome {Mention} ({Name})! <@&${role.id}> say hi`,
		);
		expect(await greeting("@everyone")).toMatchInlineSnapshot(
			`"Welcome <@<user:@everyone>> (@every​one)! <@&<role:newcomers>> say hi {"parse":[],"users":["<user:@everyone>"],"roles":["<role:newcomers>"]}"`,
		);
		await save(s, "welcome", s.welcome, "@here {Name} joined");
		expect(await greeting("someone")).toMatchInlineSnapshot(
			`"@here someone joined {"parse":["everyone"],"users":[],"roles":[]}"`,
		);
	});

	it("welcome: strips mentions for people without Mention Everyone", async () => {
		const s = setup();
		const mod = t.discord.createUser("mod");
		const modRole = s.guild.addRole("mod", Perm.ManageGuild);
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [modRole]);
		expect(
			await save(
				s,
				"welcome",
				s.welcome,
				`hi {Mention} @everyone see <#${s.config.id}>`,
				mod,
			),
		).toMatchInlineSnapshot(`
			{
			  "notes": [
			    "<:warning:0> Other mentions were removed. Only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.",
			  ],
			  "panel": "## 👋 Welcome and goodbye
			-# A message posted when someone joins the server, and another when someone leaves.
			👋 Welcome · <#<channel:welcome>>
			-# hi <@<user:bot>>  see
			🚪 Goodbye · Not set up
			-# Nothing is posted when someone leaves.",
			}
		`);
		const { greet } = await join(s, s.welcome);
		expect(t.discord.redact(greet.body.content)).toMatchInlineSnapshot(
			`"hi <@<user:newbie>>  see"`,
		);
	});

	it("welcome/goodbye: nested mentions can't slip past the strip and ping", async () => {
		// stripping must not turn "@@everyoneeveryone" into "@everyone", nor "<<@1>@&role>"
		// into a role mention (the bot has Mention Everyone)
		const s = setup();
		const role = s.guild.addRole("staff");
		const mod = t.discord.createUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		const sneaky = `@@everyoneeveryone @@herehere <<@1>@&${role.id}> hi {Mention}`;
		await save(s, "welcome", s.welcome, sneaky, mod);
		await save(s, "goodbye", s.welcome, sneaky, mod);

		const { user: newbie, greet } = await join(s, s.welcome);
		expect(
			t.discord.redact([greet.body.content, greet.body.allowed_mentions]),
		).toEqual([
			"hi <@<user:newbie>>",
			{ parse: [], users: ["<user:newbie>"], roles: [] },
		]);
		const start = t.discord.mark();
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

	it("welcome: a channel the setter can't send in is saved with a warning, and nothing is posted there until someone who can saves it", async () => {
		const s = setup();
		const modRole = s.guild.addRole("mod", Perm.ManageGuild);
		const mod = t.discord.createUser("mod");
		s.guild.addMember(mod, [modRole]);
		const hidden = s.guild.addChannel("staff-only", {
			overwrites: [
				{
					id: modRole.id,
					type: 0,
					allow: 0n,
					deny: Perm.ViewChannel | Perm.SendMessages,
				},
			],
		});
		expect(await save(s, "welcome", hidden, "hi {Mention}", mod))
			.toMatchInlineSnapshot(`
				{
				  "notes": [
				    "<:warning:0> You can't send messages in <#<channel:staff-only>>, so inter·punct won't post there for you. Choose another channel.
				Saved as you wrote it, but it isn't posted until that's fixed.",
				  ],
				  "panel": "## 👋 Welcome and goodbye
				-# A message posted when someone joins the server, and another when someone leaves.
				👋 Welcome · <#<channel:staff-only>>
				-# hi <@<user:bot>>
				⚠️ Whoever saved it last can't send messages in <#<channel:staff-only>>, so inter·punct doesn't post it there for them. Someone who can has to save it
				🚪 Goodbye · Not set up
				-# Nothing is posted when someone leaves.",
				}
			`);
		await nothingSent(() =>
			s.guild.addMember(t.discord.createUser("newbie")),
		);
		// the owner can send there: saved by them, it's posted
		await save(s, "welcome", hidden, "hi {Mention}");
		const { greet } = await join(s, hidden, "later");
		expect(t.discord.redact(greet.body.content)).toBe("hi <@<user:later>>");
	});

	it("Edit message on a welcome as posted (Apps): the welcome's form, and saving it edits that message too", async () => {
		const s = setup();
		await save(
			s,
			"welcome",
			s.welcome,
			"Hi {Name}! Welcome, {Mention}. Bye {Name}.",
		);
		await join(s, s.welcome, "new one");
		const greet = t.discord.botMessagesIn(s.welcome).at(-1)!;
		expect(t.discord.redact(greet.content)).toBe(
			"Hi new one! Welcome, <@<user:new one>>. Bye new one.",
		);
		const form = await t.discord.waitForInteractionResponse(
			t.discord.messageCommand(greet, s.owner, "Edit message"),
		);
		expect(form.type).toBe(9);
		// the welcome setting's form, with its template, not the plain message editor
		expect(JSON.stringify(form.data)).toContain(
			"Hi {Name}! Welcome, {Mention}. Bye {Name}.",
		);
		const saved = t.discord.submitLabelledModal(
			s.welcome,
			s.owner,
			form.data.custom_id,
			{
				channel: { type: 8, values: [s.welcome.id] },
				message: { type: 4, value: "Hello {Mention} ({Name})" },
			},
		);
		await t.discord.waitForInteractionResponse(saved);
		await waitForBot(t.discord);
		expect(t.discord.redact(greet.content)).toBe(
			`Hello <@<user:new one>> (new one)`,
		);
	});

	it("welcome: a message longer than a message holds is saved as typed, with a warning; the panel says why, the form has it again, and it isn't posted", async () => {
		const s = setup();
		const typed = "a".repeat(1995) + " {Mention}";
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!welcome",
		);
		await panel.press("Edit", { nth: 0 });
		const responses = await panel.submit({
			Channel: [s.welcome.id],
			Message: typed,
		});
		expect(t.discord.redact(textOf(responses.at(-1)!.data)))
			.toMatchInlineSnapshot(`
				"<:warning:0> That's too long. A message holds 2000 characters, and this one comes to 2005.
				Saved as you wrote it, but it isn't posted until that's fixed."
			`);
		expect(t.discord.redact(panel.text)).toContain(
			"⚠️ That's too long. A message holds 2000 characters, and this one comes to 2005. Until then, it isn't posted.",
		);
		// nothing to preview: it can't be posted
		expect(panel.button("Preview", 0)?.disabled).toBe(true);
		await panel.press("Edit", { nth: 0 });
		expect(formValue(panel.form, "message")).toBe(typed);
		expect(formValue(panel.form, "channel")).toEqual([s.welcome.id]);
		await nothingSent(() =>
			s.guild.addMember(t.discord.createUser("newbie")),
		);
		expect(
			await save(
				s,
				"welcome",
				s.welcome,
				"a".repeat(1900) + " {Mention}",
			),
		).toMatchObject({ notes: [] });
		await join(s, s.welcome, "later");
	});

	it("welcome: a message that only grows too long with {Mention} and {Name} filled in is saved, and posted cut to fit with …", async () => {
		const s = setup();
		const typed = "a".repeat(1985) + " {Mention}";
		expect(await save(s, "welcome", s.welcome, typed)).toMatchObject({
			notes: [],
		});
		const { greet } = await join(s, s.welcome, "newbie");
		// the mention would only fit cut in two: it goes, with the space before it
		expect(greet.body.content).toBe("a".repeat(1985) + "…");
		// cut at the end of a word, not inside the name
		await save(
			s,
			"welcome",
			s.welcome,
			"a".repeat(1930) + " welcome {Name} and {Name}, have fun",
		);
		const named = await join(s, s.welcome, "x".repeat(32));
		const content = named.greet.body.content as string;
		expect(content.length).toBeLessThanOrEqual(2000);
		expect(content).toBe(
			"a".repeat(1930) + " welcome " + "x".repeat(32) + " and…",
		);
	});

	it("welcome: a design code that doesn't read is saved as typed, with a warning; the panel says why, the form has it again, and it isn't posted", async () => {
		const s = setup();
		const typed = "ipd1.cut-short";
		expect(await save(s, "welcome", s.welcome, typed))
			.toMatchInlineSnapshot(`
				{
				  "notes": [
				    "<:warning:0> That design code is cut short or changed. Copy it from the website again.
				Saved as you wrote it, but it isn't posted until that's fixed.",
				  ],
				  "panel": "## 👋 Welcome and goodbye
				-# A message posted when someone joins the server, and another when someone leaves.
				👋 Welcome · <#<channel:welcome>>
				-# ipd1.cut-short
				⚠️ That design code is cut short or changed. Copy it from the website again. Until then, it isn't posted.
				🚪 Goodbye · Not set up
				-# Nothing is posted when someone leaves.",
				}
			`);
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!welcome",
		);
		await panel.press("Edit", { nth: 0 });
		expect(formValue(panel.form, "message")).toBe(typed);
		await nothingSent(() =>
			s.guild.addMember(t.discord.createUser("newbie")),
		);
	});

	it("Edit on a welcome as posted, saved too long: the setting is saved with a warning, and that message stays", async () => {
		const s = setup();
		await save(s, "welcome", s.welcome, "Welcome {Mention}");
		const { greet } = await join(s, s.welcome);
		const posted = t.discord.botMessagesIn(s.welcome).at(-1)!;
		const typed = "b".repeat(2001) + " {Mention}";
		expect(await editPosted(s, posted, s.welcome, typed))
			.toMatchInlineSnapshot(`
				"<:warning:0> That's too long. A message holds 2000 characters, and this one comes to 2011.
				Saved as you wrote it, but it isn't posted until that's fixed."
			`);
		expect(t.discord.redact(posted.content)).toBe(
			t.discord.redact(greet.body.content),
		);
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!welcome",
		);
		await panel.press("Edit", { nth: 0 });
		expect(formValue(panel.form, "message")).toBe(typed);
	});

	it("Edit on a welcome without {Mention}, saved with one: the setting changes, the posted message stays", async () => {
		const s = setup();
		await save(s, "welcome", s.welcome, "Hello there!");
		await join(s, s.welcome, "new one");
		const greet = t.discord.botMessagesIn(s.welcome).at(-1)!;
		const form = await t.discord.waitForInteractionResponse(
			t.discord.messageCommand(greet, s.owner, "Edit message"),
		);
		const answer = await t.discord.waitForInteractionResponse(
			t.discord.submitLabelledModal(
				s.welcome,
				s.owner,
				form.data.custom_id,
				{
					channel: { type: 8, values: [s.welcome.id] },
					message: { type: 4, value: "Hi {Mention}!" },
				},
			),
		);
		expect(t.discord.redact(textOf(answer.data))).toContain(
			"This one is left as it was, since it doesn't show who it was for.",
		);
		await waitForBot(t.discord);
		expect(greet.content).toBe("Hello there!");
	});

	/**
	 * `user` opens Apps → Edit message on the posted `message` and submits its form with
	 * `channel` (none: no channel chosen) and `text`: the private answer.
	 */
	async function editPosted(
		s: S,
		message: FakeMessage,
		channel: FakeChannel | undefined,
		text: string,
	) {
		const form = await t.discord.waitForInteractionResponse(
			t.discord.messageCommand(message, s.owner, "Edit message"),
		);
		const answer = await t.discord.waitForInteractionResponse(
			t.discord.submitLabelledModal(
				s.welcome,
				s.owner,
				form.data.custom_id,
				{
					channel: { type: 8, values: channel ? [channel.id] : [] },
					message: { type: 4, value: text },
				},
			),
		);
		// saved, problems and all: nothing to keep editing
		expect(JSON.stringify(answer.data)).not.toContain("Keep editing");
		await waitForBot(t.discord);
		return t.discord.redact(textOf(answer.data));
	}

	it("Edit on a welcome as posted, saved without a channel: the welcome is off, and that message stays", async () => {
		const s = setup();
		await save(s, "welcome", s.welcome, "Welcome {Mention}");
		const { greet } = await join(s, s.welcome);
		const posted = t.discord.botMessagesIn(s.welcome).at(-1)!;
		expect(
			await editPosted(s, posted, undefined, "Welcome {Mention}"),
		).toMatchInlineSnapshot(
			`"<:warning:0> Saved. The welcome message is off because it has no channel."`,
		);
		expect(t.discord.redact(posted.content)).toBe(
			t.discord.redact(greet.body.content),
		);
		await nothingSent(() =>
			s.guild.addMember(t.discord.createUser("later")),
		);
	});

	it("Edit on a goodbye as posted: saving changes that message too; saved empty, the goodbye is off", async () => {
		const s = setup();
		const leaver = t.discord.createUser("leaver");
		s.guild.addMember(leaver);
		await save(s, "goodbye", s.welcome, "Bye {Name}");
		const start = t.discord.mark();
		t.discord.memberLeaves(s.guild, leaver);
		await t.discord.waitForBotMessage(s.welcome, { after: start });
		const bye = t.discord.botMessagesIn(s.welcome).at(-1)!;
		expect(
			await editPosted(s, bye, s.welcome, "So long, {Name}"),
		).toMatchInlineSnapshot(
			`"<:success:0> Saved. The goodbye message is posted in <#<channel:welcome>> when someone leaves. This one is changed too."`,
		);
		expect(bye.content).toBe("So long, leaver");
		expect(await editPosted(s, bye, s.welcome, "")).toMatchInlineSnapshot(
			`"<:warning:0> Saved. The goodbye message is off because it has no text."`,
		);
		expect(bye.content).toBe("So long, leaver");
	});

	it("goodbye: members who left while it couldn't be posted show on the panel", async () => {
		const s = setup();
		await save(s, "goodbye", s.welcome, "Bye {Name}");
		// someone takes Send Messages away from the bot in #welcome
		s.guild.setOverwrites(s.welcome, [
			{
				id: t.discord.botUser.id,
				type: 1,
				allow: 0n,
				deny: Perm.SendMessages,
			},
		]);
		await waitForBot(t.discord);
		const card = async () =>
			t.discord
				.redact(textOf(await openPanel(s)))
				.replace(/<t:\d+:R>/g, "<t:…:R>")
				.split("\n")
				.slice(-2);
		const leavers = ["first", "second"].map((name) => {
			const user = t.discord.createUser(name);
			s.guild.addMember(user);
			return user;
		});
		await waitForBot(t.discord);
		await nothingSent(() => t.discord.memberLeaves(s.guild, leavers[0]!));
		expect(await card()).toMatchInlineSnapshot(`
			[
			  "-# Bye inter·punct",
			  "⚠️ inter·punct can't send messages in <#<channel:welcome>>. Give it **Send Messages** there, or choose another channel. A member left without it <t:…:R>",
			]
		`);
		await nothingSent(() => t.discord.memberLeaves(s.guild, leavers[1]!));
		expect(await card()).toMatchInlineSnapshot(`
			[
			  "-# Bye inter·punct",
			  "⚠️ inter·punct can't send messages in <#<channel:welcome>>. Give it **Send Messages** there, or choose another channel. 2 members left without it since <t:…:R>",
			]
		`);
	});

	it("welcome: a config stored by the old bot keeps pinging what it mentions", async () => {
		t.discord.allowPings(); // the role ping is the point
		const guild = t.discord.createGuild();
		const welcome = guild.addChannel("welcome");
		const role = guild.addRole("newcomers");
		await t.bot.query(
			"insert into guilds (id, prefix, member_messages) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					welcome: {
						message: `Welcome {Mention}! <@&${role.id}> say hi`,
						channel: welcome.id,
					},
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		guild.addUser("newbie");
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
		// what the migrations made of the old bot's welcome and goodbye columns ("Hi %s
		// (@s)!", "Bye %s")
		const guild = t.discord.createGuild();
		const system = guild.addChannel("system");
		guild.systemChannelId = system.id;
		const old = (message: string) => ({ message, inSystemChannel: true });
		await t.bot.query(
			"insert into guilds (id, prefix, member_messages) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					welcome: old("Hi {Name} ({Mention})!"),
					goodbye: old("Bye {Name}"),
				}),
			],
		);
		t.discord.deliverGuild(guild);
		let start = t.discord.mark();
		const newbie = guild.addUser("newbie");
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

	it("a message posted in the system channel shows that channel on the panel", async () => {
		const guild = t.discord.createGuild();
		const config = guild.addChannel("config");
		const system = guild.addChannel("system");
		guild.systemChannelId = system.id;
		await t.bot.query(
			"insert into guilds (id, prefix, member_messages) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					welcome: { message: "Hi {Name}!", inSystemChannel: true },
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		t.discord.userSends(config, guild.owner, "ip!welcome");
		const panel = await t.discord.waitForBotMessage(config, {
			after: start,
		});
		expect(t.discord.redact(textOf(panel.body))).toMatchInlineSnapshot(`
			"## 👋 Welcome and goodbye
			-# A message posted when someone joins the server, and another when someone leaves.
			👋 Welcome · <#<channel:system>>
			-# Hi inter·punct!
			🚪 Goodbye · Not set up
			-# Nothing is posted when someone leaves."
		`);
	});

	it("welcome: an empty message turns it off", async () => {
		const s = setup();
		await save(s, "welcome", s.welcome, "Welcome {Mention}");
		expect(await save(s, "welcome", s.welcome, "")).toMatchInlineSnapshot(`
			{
			  "notes": [],
			  "panel": "## 👋 Welcome and goodbye
			-# A message posted when someone joins the server, and another when someone leaves.
			👋 Welcome · Not set up
			-# Nothing is posted when someone joins.
			⚠️ No message yet. Write one to turn it on
			🚪 Goodbye · Not set up
			-# Nothing is posted when someone leaves.",
			}
		`);
		await nothingSent(() =>
			s.guild.addMember(t.discord.createUser("newbie")),
		);
	});

	it("welcome: Turn off keeps its channel and text, posts nothing, and Turn on posts it again", async () => {
		const s = setup();
		await save(s, "welcome", s.welcome, "Welcome {Mention}");
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!welcome",
		);
		await panel.press("Turn off");
		expect(t.discord.redact(textOf(panel.message))).toMatchInlineSnapshot(`
			"## 👋 Welcome and goodbye
			-# A message posted when someone joins the server, and another when someone leaves.
			👋 Welcome · Off
			-# Welcome <@<user:bot>>
			🚪 Goodbye · Not set up
			-# Nothing is posted when someone leaves."
		`);
		expect(panel.button("Turn on")).toBeDefined();
		await nothingSent(() =>
			s.guild.addMember(t.discord.createUser("newbie")),
		);
		// saving the form keeps it off
		const saved = await save(s, "welcome", s.welcome, "Hi {Mention}");
		expect(saved.panel).toContain("👋 Welcome · Off");
		await nothingSent(() =>
			s.guild.addMember(t.discord.createUser("other")),
		);
		const again = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!welcome",
		);
		await again.press("Turn on");
		expect(t.discord.redact(textOf(again.message))).toContain(
			"👋 Welcome · <#<channel:welcome>>",
		);
		const { greet } = await join(s, s.welcome, "third");
		expect(t.discord.redact(greet.body.content)).toBe("Hi <@<user:third>>");
	});

	it("welcome: an announcement channel works", async () => {
		const s = setup();
		const news = s.guild.addChannel("news", { type: 5 });
		const saved = await save(s, "welcome", news, "Welcome {Mention}");
		expect(saved.panel).toContain("👋 Welcome · <#<channel:news>>");
		expect(saved.panel).not.toContain("⚠️");
		const { greet } = await join(s, news);
		expect(t.discord.redact(greet.body.content)).toBe(
			"Welcome <@<user:newbie>>",
		);
	});

	it("welcome: no channel chosen turns it off", async () => {
		const s = setup();
		await save(s, "welcome", s.welcome, "Welcome {Mention}");
		expect(await save(s, "welcome", undefined, "Welcome {Mention}"))
			.toMatchInlineSnapshot(`
				{
				  "notes": [],
				  "panel": "## 👋 Welcome and goodbye
				-# A message posted when someone joins the server, and another when someone leaves.
				👋 Welcome · Not set up
				-# Welcome <@<user:bot>>
				⚠️ No channel yet. Choose one to turn it on
				🚪 Goodbye · Not set up
				-# Nothing is posted when someone leaves.",
				}
			`);
		await nothingSent(() =>
			s.guild.addMember(t.discord.createUser("newbie")),
		);
	});

	it("welcome: a channel the bot can't send in shows a warning on the panel", async () => {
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
		expect(await save(s, "welcome", locked, "Welcome {Mention}"))
			.toMatchInlineSnapshot(`
				{
				  "notes": [],
				  "panel": "## 👋 Welcome and goodbye
				-# A message posted when someone joins the server, and another when someone leaves.
				👋 Welcome · <#<channel:locked>>
				-# Welcome <@<user:bot>>
				⚠️ inter·punct can't send messages in <#<channel:locked>>. Give it **Send Messages** there, or choose another channel
				🚪 Goodbye · Not set up
				-# Nothing is posted when someone leaves.",
				}
			`);
	});

	it("welcome: members it couldn't be posted for show on the panel and in /settings until one is posted", async () => {
		const s = setup();
		const deny = (id: string) => [
			{ id, type: 1 as const, allow: 0n, deny: Perm.SendMessages },
		];
		await save(s, "welcome", s.welcome, "Welcome {Mention}");
		// someone takes Send Messages away from the bot in #welcome
		s.guild.setOverwrites(s.welcome, deny(t.discord.botUser.id));
		await waitForBot(t.discord);
		for (const name of ["first", "second"])
			await nothingSent(() =>
				s.guild.addMember(t.discord.createUser(name)),
			);
		const card = async () =>
			t.discord
				.redact(textOf(await openPanel(s)))
				.replace(/<t:\d+:R>/g, "<t:…:R>");
		expect(await card()).toMatchInlineSnapshot(`
			"## 👋 Welcome and goodbye
			-# A message posted when someone joins the server, and another when someone leaves.
			👋 Welcome · <#<channel:welcome>>
			-# Welcome <@<user:bot>>
			⚠️ inter·punct can't send messages in <#<channel:welcome>>. Give it **Send Messages** there, or choose another channel. 2 members joined without it since <t:…:R>
			🚪 Goodbye · Not set up
			-# Nothing is posted when someone leaves."
		`);
		const start = t.discord.mark();
		t.discord.userSends(s.config, s.owner, "ip!settings");
		await t.discord.waitForBotMessage(s.config, { after: start });
		expect(
			t.discord.redact(textOf(t.discord.botMessagesIn(s.config).at(-1))),
		).toContain("Welcome: <#<channel:welcome>> ⚠️ not posted");

		// the permission is back
		s.guild.setOverwrites(s.welcome, []);
		await waitForBot(t.discord);
		expect(await card()).toMatchInlineSnapshot(`
			"## 👋 Welcome and goodbye
			-# A message posted when someone joins the server, and another when someone leaves.
			👋 Welcome · <#<channel:welcome>>
			-# Welcome <@<user:bot>>
			⚠️ 2 members joined without it since <t:…:R>. inter·punct can post in <#<channel:welcome>> now, so the next one gets it
			🚪 Goodbye · Not set up
			-# Nothing is posted when someone leaves."
		`);
		await join(s, s.welcome, "third");
		await waitForBot(t.discord);
		expect(await card()).toMatchInlineSnapshot(`
			"## 👋 Welcome and goodbye
			-# A message posted when someone joins the server, and another when someone leaves.
			👋 Welcome · <#<channel:welcome>>
			-# Welcome <@<user:bot>>
			🚪 Goodbye · Not set up
			-# Nothing is posted when someone leaves."
		`);
	});

	it("welcome: Discord refusing the post counts the member as missed, not as an error", async () => {
		const s = setup();
		await save(s, "welcome", s.welcome, "Welcome {Mention}");
		// changed without telling the bot: its state still says it can post
		s.welcome.permission_overwrites = [
			{
				id: t.discord.botUser.id,
				type: 1,
				allow: 0n,
				deny: Perm.SendMessages,
			},
		];
		s.guild.addMember(t.discord.createUser("newbie"));
		await waitForBot(t.discord);
		expect(
			t.discord
				.redact(textOf(await openPanel(s)))
				.replace(/<t:\d+:R>/g, "<t:…:R>"),
		).toMatchInlineSnapshot(`
			"## 👋 Welcome and goodbye
			-# A message posted when someone joins the server, and another when someone leaves.
			👋 Welcome · <#<channel:welcome>>
			-# Welcome <@<user:bot>>
			⚠️ A member joined without it <t:…:R> because Discord didn't let inter·punct post in <#<channel:welcome>>. Check that inter·punct has **View Channel** and **Send Messages** there
			🚪 Goodbye · Not set up
			-# Nothing is posted when someone leaves."
		`);
	});

	it("goodbye: set, then a leaving member is announced", async () => {
		const s = setup();
		const leaver = t.discord.createUser("leaver");
		s.guild.addMember(leaver);
		expect(await save(s, "goodbye", s.welcome, "Bye {Name} ({Mention})"))
			.toMatchInlineSnapshot(`
				{
				  "notes": [],
				  "panel": "## 👋 Welcome and goodbye
				-# A message posted when someone joins the server, and another when someone leaves.
				👋 Welcome · Not set up
				-# Nothing is posted when someone joins.
				🚪 Goodbye · <#<channel:welcome>>
				-# Bye inter·punct \\(<@<user:bot>>\\)",
				}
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

	it("goodbye: an empty message turns it off", async () => {
		const s = setup();
		await save(s, "goodbye", s.welcome, "Bye {Name}");
		await save(s, "goodbye", s.welcome, "");
		const leaver = t.discord.createUser("leaver");
		s.guild.addMember(leaver);
		await waitForBot(t.discord);
		await nothingSent(() => t.discord.memberLeaves(s.guild, leaver));
	});

	it("requires Manage Server", async () => {
		const s = setup();
		const member = t.discord.createUser("member");
		s.guild.addMember(member);
		const reply = await openPanel(s, member);
		expect(t.discord.redact(textOf(reply))).toMatchInlineSnapshot(
			`"<:error:0> You need the **Manage Server** permission to use \`ip!welcome\`."`,
		);
	});

	it("goodbye: strips mentions for people without Mention Everyone; only mentions leaves it empty, so off", async () => {
		const s = setup();
		const mod = t.discord.createUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		expect(await save(s, "goodbye", s.welcome, "bye @everyone", mod))
			.toMatchInlineSnapshot(`
				{
				  "notes": [
				    "<:warning:0> Other mentions were removed. Only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.",
				  ],
				  "panel": "## 👋 Welcome and goodbye
				-# A message posted when someone joins the server, and another when someone leaves.
				👋 Welcome · Not set up
				-# Nothing is posted when someone joins.
				🚪 Goodbye · <#<channel:welcome>>
				-# bye",
				}
			`);
		expect(await save(s, "goodbye", s.welcome, "@everyone", mod))
			.toMatchInlineSnapshot(`
				{
				  "notes": [
				    "<:warning:0> Other mentions were removed. Only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.",
				  ],
				  "panel": "## 👋 Welcome and goodbye
				-# A message posted when someone joins the server, and another when someone leaves.
				👋 Welcome · Not set up
				-# Nothing is posted when someone joins.
				🚪 Goodbye · Not set up
				-# Nothing is posted when someone leaves.
				⚠️ No message yet. Write one to turn it on",
				}
			`);
	});

	it("welcome: a channel that isn't a text channel shows a warning, and nothing is posted there", async () => {
		const s = setup();
		const voice = s.guild.addChannel("voice", { type: 2 });
		expect(await save(s, "welcome", voice, "hi {Mention}"))
			.toMatchInlineSnapshot(`
				{
				  "notes": [],
				  "panel": "## 👋 Welcome and goodbye
				-# A message posted when someone joins the server, and another when someone leaves.
				👋 Welcome · <#<channel:voice>>
				-# hi <@<user:bot>>
				⚠️ <#<channel:voice>> isn't a text channel. Choose another channel
				🚪 Goodbye · Not set up
				-# Nothing is posted when someone leaves.",
				}
			`);
		await nothingSent(() =>
			s.guild.addMember(t.discord.createUser("newbie")),
		);
	});

	it("welcome: the channel was deleted since: nothing is sent", async () => {
		const s = setup();
		const gone = s.guild.addChannel("gone");
		await save(s, "welcome", gone, "hi {Mention}");
		t.discord.userDeletesChannel(gone);
		await nothingSent(() =>
			s.guild.addMember(t.discord.createUser("newbie")),
		);
	});

	it("the panel doesn't open in DMs", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.owner);
		const start = t.discord.mark();
		t.discord.userSends(dm, s.owner, "ip!welcome");
		const reply = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
			`"<:error:0> You can only use \`ip!welcome\` in a server, not in DMs."`,
		);
	});

	it("/welcome opens the panel privately; it needs Manage Server", async () => {
		const s = setup();
		const member = t.discord.createUser("member");
		s.guild.addMember(member);
		const open = async (user: FakeUser) => {
			const ix = t.discord.slashCommand(s.config, user, "welcome", []);
			const r = await t.discord.waitForInteractionResponse(ix);
			return {
				type: r.type,
				flags: r.data?.flags,
				text: t.discord.redact(textOf(r.data ?? {})),
			};
		};
		expect(await open(s.owner)).toMatchInlineSnapshot(`
			{
			  "flags": 32832,
			  "text": "## 👋 Welcome and goodbye
			-# A message posted when someone joins the server, and another when someone leaves.
			👋 Welcome · Not set up
			-# Nothing is posted when someone joins.
			🚪 Goodbye · Not set up
			-# Nothing is posted when someone leaves.",
			  "type": 4,
			}
		`);
		expect(await open(member)).toMatchInlineSnapshot(`
			{
			  "flags": 64,
			  "text": "<:error:0> You need the **Manage Server** permission to use </welcome:<id>>.",
			  "type": 4,
			}
		`);
	});

	it("the old commands say where welcome and goodbye messages are set now", async () => {
		const s = setup();
		const said = [];
		for (const cmd of [
			`ip!messages set welcome <#${s.welcome.id}> hi {Mention}`,
			"ip!messages remove goodbye",
			"ip!settings events welcome",
			"ip!messages",
		]) {
			const start = t.discord.mark();
			t.discord.userSends(s.config, s.owner, cmd);
			const reply = await t.discord.waitForBotMessage(s.config, {
				after: start,
			});
			said.push(t.discord.redact(reply.body.content));
		}
		expect(said).toMatchInlineSnapshot(`
			[
			  "\`ip!messages set welcome\` has a new home. The welcome and goodbye messages are set up in one place now: </welcome:<id>>, then **Edit** on the message.",
			  "\`ip!messages remove goodbye\` has a new home. The welcome and goodbye messages are set up in one place now: </welcome:<id>>, then **Edit** on the message.",
			  "\`ip!settings events welcome\` has a new home. The welcome and goodbye messages are set up in one place now: </welcome:<id>>, then **Edit** on the message.",
			  "\`ip!messages\` has a new home. The welcome and goodbye messages are set up in </welcome:<id>>.",
			]
		`);
		// and nothing was saved
		await nothingSent(() =>
			s.guild.addMember(t.discord.createUser("newbie")),
		);
	});
});
