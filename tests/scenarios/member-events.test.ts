// What the bot does when members join or leave: name-screening autoban, welcome and goodbye
// messages (ip!messages) incl. {SystemMessagesChannel}. These run on the raw member events
// and the bot's own guild state (src/transport/guilds.ts).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { ALL_PERMISSIONS, Perm } from "../harness/fake-discord";

// a server configured with the old bot's welcome/goodbye columns: they go to the system channel
const LEGACY = "900000000000000101";

describe("member join/leave", () => {
	const t = useBot({
		async beforeStart(query) {
			await query(
				"insert into guilds (id, prefix, welcome, goodbye) values (?, 'ip!', ?, ?)",
				[LEGACY, "hi @s (%s)", "bye %s"],
			);
		},
	});

	function setup(opts: { botPermissions?: bigint; id?: string } = {}) {
		const guild = t.discord.createGuild(opts);
		const config = guild.addChannel("config");
		const welcome = guild.addChannel("welcome");
		return { guild, config, welcome, owner: guild.owner };
	}
	async function cmd(s: ReturnType<typeof setup>, text: string) {
		const start = t.discord.mark();
		t.discord.userSends(s.config, s.owner, text);
		await t.discord.waitForBotMessage(s.config, { after: start });
	}
	const bans = (start: number) =>
		t.discord.callsSince(
			start,
			(c) => c.route === "PUT /guilds/:guild_id/bans/:user_id",
		);

	it("autoban: a member whose name contains a screened word is banned, with the reason", async () => {
		const s = setup();
		t.discord.deliverGuild(s.guild);
		await cmd(s, "ip!autoban add\nfree nitro");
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
		t.discord.deliverGuild(s.guild);
		await cmd(s, "ip!autoban add\nfree nitro");
		const start = t.discord.mark();
		s.guild.addMember(t.discord.makeUser("free nitro mod"), [high]);
		await new Promise((r) => setTimeout(r, 400));
		expect(bans(start)).toEqual([]);

		const s2 = setup({
			botPermissions:
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.BanMembers,
		});
		t.discord.deliverGuild(s2.guild);
		await cmd(s2, "ip!autoban add\nfree nitro");
		const start2 = t.discord.mark();
		s2.guild.addMember(t.discord.makeUser("free nitro"));
		await new Promise((r) => setTimeout(r, 400));
		expect(bans(start2)).toEqual([]);
	});

	it("autoban and a welcome message: the ban comes first, then the welcome is still sent", async () => {
		const s = setup();
		t.discord.deliverGuild(s.guild);
		await cmd(s, "ip!autoban add\nfree nitro");
		await cmd(s, `ip!messages set welcome <#${s.welcome.id}> hi {Name}`);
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
		const s = setup({ id: LEGACY });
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
		t.discord.deliverGuild(s.guild);
		await cmd(s, `ip!messages set welcome <#${voice.id}> hi {Mention}`);
		const start = t.discord.mark();
		s.guild.addMember(t.discord.makeUser("newbie"));
		await new Promise((r) => setTimeout(r, 400));
		expect(t.discord.callsSince(start, (c) => c.method === "POST")).toEqual(
			[],
		);
	});
});
