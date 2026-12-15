// What the bot does when members join or leave: name-screening autoban, then the welcome and
// goodbye messages, including an old config's {SystemMessagesChannel}. These run on the raw
// member events and the bot's own guild state (src/transport/guilds.ts). The settings are
// stored in the guild's row the way the /autoban and /msgs setup panels store them
// (src/bot/features/autoban/storage.ts, src/bot/features/welcome/storage.ts); the panels
// themselves are tested in settings.test.ts and welcome-goodbye.test.ts.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { ALL_PERMISSIONS, Perm } from "../harness/fake-discord";

type Message = { action: "message"; message: string; channel: string };

describe("member join/leave", () => {
	const t = useBot();

	function setup(opts: { botPermissions?: bigint } = {}) {
		const guild = t.discord.createGuild(opts);
		const config = guild.addChannel("config");
		const welcome = guild.addChannel("welcome");
		return { guild, config, welcome, owner: guild.owner };
	}

	/** The guild's stored settings, before it is delivered (the bot reads them on first use). */
	async function store(
		s: ReturnType<typeof setup>,
		settings: {
			autoban?: string[];
			messages?: { welcome?: Message; goodbye?: Message };
		},
	) {
		await t.bot.query(
			"insert into guilds (id, prefix, autoban, member_messages) values (?, 'ip!', ?, ?)",
			[
				s.guild.id,
				settings.autoban ? JSON.stringify(settings.autoban) : null,
				settings.messages ? JSON.stringify(settings.messages) : null,
			],
		);
	}
	const welcomeIn = (channel: string, message: string): Message => ({
		action: "message",
		message,
		channel,
	});

	const bans = (start: number) =>
		t.discord.callsSince(
			start,
			(c) => c.route === "PUT /guilds/:guild_id/bans/:user_id",
		);

	it("autoban: a member whose name contains a screened word is banned, with the reason", async () => {
		const s = setup();
		await store(s, { autoban: ["free nitro"] });
		t.discord.deliverGuild(s.guild);
		const start = t.discord.mark();
		const spammer = t.discord.makeUser("get FREE NITRO here");
		s.guild.addMember(spammer);
		const ban = await t.discord.waitForCall(
			(c) => c.route === "PUT /guilds/:guild_id/bans/:user_id",
			{ after: start },
		);
		expect(ban.params).toEqual({
			guild_id: s.guild.id,
			user_id: spammer.id,
		});
		expect(ban.auditLogReason).toBe(
			"Name contains dissallowed words: free nitro",
		);
		// someone else joins: nothing
		const mark = t.discord.mark();
		s.guild.addMember(t.discord.makeUser("regular person"));
		await new Promise((r) => setTimeout(r, 300));
		expect(bans(mark)).toEqual([]);
	});

	it("autoban: no ban for a member the bot doesn't outrank, or without Ban Members", async () => {
		const s = setup();
		const high = s.guild.addRole("above the bot"); // created after the bot's role: higher
		await store(s, { autoban: ["free nitro"] });
		t.discord.deliverGuild(s.guild);
		const start = t.discord.mark();
		s.guild.addMember(t.discord.makeUser("free nitro mod"), [high]);
		await new Promise((r) => setTimeout(r, 400));
		expect(bans(start)).toEqual([]);

		const s2 = setup({
			botPermissions:
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.BanMembers,
		});
		await store(s2, { autoban: ["free nitro"] });
		t.discord.deliverGuild(s2.guild);
		const start2 = t.discord.mark();
		s2.guild.addMember(t.discord.makeUser("free nitro"));
		await new Promise((r) => setTimeout(r, 400));
		expect(bans(start2)).toEqual([]);
	});

	it("autoban and a welcome message: the ban comes first, then the welcome is still sent", async () => {
		const s = setup();
		await store(s, {
			autoban: ["free nitro"],
			messages: { welcome: welcomeIn(s.welcome.id, "hi {Name}") },
		});
		t.discord.deliverGuild(s.guild);
		const start = t.discord.mark();
		s.guild.addMember(t.discord.makeUser("free nitro"));
		await t.discord.waitForBotMessage(s.welcome, { after: start });
		expect(
			t.discord
				.callsSince(
					start,
					(c) =>
						c.route === "PUT /guilds/:guild_id/bans/:user_id" ||
						c.route === "POST /channels/:channel_id/messages",
				)
				.map((c) => c.route),
		).toEqual([
			"PUT /guilds/:guild_id/bans/:user_id",
			"POST /channels/:channel_id/messages",
		]);
	});

	it("old configs: welcome and goodbye in the system channel, with the user's name", async () => {
		// what the settings cleanup migration made of the old welcome/goodbye columns
		const s = setup();
		await store(s, {
			messages: {
				welcome: welcomeIn(
					"{SystemMessagesChannel}",
					"hi {Mention} ({Name})",
				),
				goodbye: welcomeIn("{SystemMessagesChannel}", "bye {Name}"),
			},
		});
		s.guild.systemChannelId = s.welcome.id;
		t.discord.deliverGuild(s.guild);
		const start = t.discord.mark();
		const newbie = t.discord.makeUser("newbie");
		s.guild.addMember(newbie);
		const hi = await t.discord.waitForBotMessage(s.welcome, {
			after: start,
		});
		expect(t.discord.redact(hi.body.content)).toBe(
			"hi <@<user:newbie>> (newbie)",
		);
		expect(hi.body.allowed_mentions.users).toEqual([newbie.id]);
		const mark = t.discord.mark();
		t.discord.memberLeaves(s.guild, newbie);
		const bye = await t.discord.waitForBotMessage(s.welcome, {
			after: mark,
		});
		expect(bye.body.content).toBe("bye newbie");
	});

	it("welcome to a channel that isn't a text channel: nothing sent", async () => {
		const s = setup();
		const voice = s.guild.addChannel("voice", { type: 2 });
		await store(s, {
			messages: { welcome: welcomeIn(voice.id, "hi {Mention}") },
		});
		t.discord.deliverGuild(s.guild);
		const start = t.discord.mark();
		s.guild.addMember(t.discord.makeUser("newbie"));
		await new Promise((r) => setTimeout(r, 400));
		expect(t.discord.callsSince(start, (c) => c.method === "POST")).toEqual(
			[],
		);
	});
});
