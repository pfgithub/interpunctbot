// What the bot does when members join or leave: name-screening autoban, welcome and goodbye
// messages (set in /autoban and /msgs setup; stored here before the server is delivered). These run on the raw member events
// and the bot's own guild state (src/transport/guilds.ts).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { ALL_PERMISSIONS, Perm } from "../harness/fake-discord";

describe("member join/leave", () => {
	const t = useBot();

	function setup(opts: { botPermissions?: bigint; id?: string } = {}) {
		const guild = t.discord.createGuild(opts);
		const config = guild.addChannel("config");
		const welcome = guild.addChannel("welcome");
		return { guild, config, welcome, owner: guild.owner };
	}
	/**
	 * Delivers the server with these settings stored, as the autoban and welcome panels
	 * store them (/autoban's words, /msgs setup's welcome message).
	 */
	async function deliver(
		s: ReturnType<typeof setup>,
		opts: {
			autoban?: string[];
			welcome?: { channel: string; message: string };
		},
	) {
		await t.bot.query(
			"insert into guilds (id, prefix, autoban, events) values (?, 'ip!', ?, ?)",
			[
				s.guild.id,
				opts.autoban ? JSON.stringify(opts.autoban) : null,
				opts.welcome
					? JSON.stringify({
							userJoin: { action: "message", ...opts.welcome },
						})
					: null,
			],
		);
		t.discord.deliverGuild(s.guild);
	}
	const bans = (start: number) =>
		t.discord.callsSince(
			start,
			(c) => c.route === "PUT /guilds/:guild_id/bans/:user_id",
		);

	it("autoban: a member whose name contains a screened word is banned, with the reason", async () => {
		const s = setup();
		await deliver(s, { autoban: ["free nitro"] });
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
		await deliver(s, { autoban: ["free nitro"] });
		const start = t.discord.mark();
		s.guild.addMember(t.discord.makeUser("free nitro mod"), [high]);
		await new Promise((r) => setTimeout(r, 400));
		expect(bans(start)).toEqual([]);

		const s2 = setup({
			botPermissions:
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.BanMembers,
		});
		await deliver(s2, { autoban: ["free nitro"] });
		const start2 = t.discord.mark();
		s2.guild.addMember(t.discord.makeUser("free nitro"));
		await new Promise((r) => setTimeout(r, 400));
		expect(bans(start2)).toEqual([]);
	});

	it("autoban and a welcome message: the ban comes first, then the welcome is still sent", async () => {
		const s = setup();
		await deliver(s, {
			autoban: ["free nitro"],
			welcome: { channel: s.welcome.id, message: "hi {Name}" },
		});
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

	it("welcome to a channel that isn't a text channel: nothing sent", async () => {
		const s = setup();
		const voice = s.guild.addChannel("voice", { type: 2 });
		await deliver(s, {
			welcome: { channel: voice.id, message: "hi {Mention}" },
		});
		const start = t.discord.mark();
		s.guild.addMember(t.discord.makeUser("newbie"));
		await new Promise((r) => setTimeout(r, 400));
		expect(t.discord.callsSince(start, (c) => c.method === "POST")).toEqual(
			[],
		);
	});
});
