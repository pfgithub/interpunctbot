// What the bot does when members join or leave: name-screening autoban before the welcome
// message, and the welcome and goodbye messages, including ones posted in the server's system
// channel. These run on the raw member events and the bot's own guild state
// (src/transport/guilds.ts). The settings are stored in the guild's row the way the /autoban
// and /msgs setup panels store them (src/bot/features/autoban/storage.ts,
// src/bot/features/welcome/storage.ts); the panels, and who autoban bans, are tested in
// autoban.test.ts and welcome-goodbye.test.ts.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { sleep } from "../../src/lib/sleep";

type Message =
	| { message: string; channel: string }
	| { message: string; inSystemChannel: true };

describe("member join/leave", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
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
		message,
		channel,
	});

	it("autoban and a welcome message: the ban comes first, then the welcome is still sent", async () => {
		const s = setup();
		await store(s, {
			autoban: ["free nitro"],
			messages: { welcome: welcomeIn(s.welcome.id, "hi {Name}") },
		});
		t.discord.deliverGuild(s.guild);
		const start = t.discord.mark();
		s.guild.addMember(t.discord.createUser("free nitro"));
		await t.discord.waitForBotMessage(s.welcome, { after: start });
		expect(
			t.discord
				.callsSince(
					start,
					(c) =>
						c.route === "PUT /guilds/:guild/bans/:user" ||
						c.route === "POST /channels/:channel/messages",
				)
				.map((c) => c.route),
		).toEqual([
			"PUT /guilds/:guild/bans/:user",
			"POST /channels/:channel/messages",
		]);
	});

	it("welcome and goodbye in the system channel, with the user's name", async () => {
		// what the migrations made of the old bot's welcome and goodbye columns
		const s = setup();
		await store(s, {
			messages: {
				welcome: {
					message: "hi {Mention} ({Name})",
					inSystemChannel: true,
				},
				goodbye: { message: "bye {Name}", inSystemChannel: true },
			},
		});
		s.guild.systemChannelId = s.welcome.id;
		t.discord.deliverGuild(s.guild);
		const start = t.discord.mark();
		const newbie = t.discord.createUser("newbie");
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
		s.guild.addMember(t.discord.createUser("newbie"));
		await sleep(400);
		expect(t.discord.callsSince(start, (c) => c.method === "POST")).toEqual(
			[],
		);
	});
});
