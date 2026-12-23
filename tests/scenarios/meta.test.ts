// Small commands that misc.test.ts doesn't cover: the test/debug replies, the bot
// owner's commands, /diagnose's ticket hint, and what /test and /diagnose say the bot
// lacks in the channel.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { Perm, type FakeChannel, type FakeUser } from "../../sim/fake-discord";
import { postsAnswering } from "../harness/conversation";
import { textOf } from "../harness/layout";

const HOSTER_ID = "900000000000000001";

function harness(t: ReturnType<typeof useBot>) {
	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		const hoster: FakeUser = {
			...t.discord.createUser("hoster"),
			id: HOSTER_ID,
		};
		guild.addMember(hoster);
		t.discord.deliverGuild(guild);
		return { guild, general, member, hoster, owner: guild.owner };
	}

	/** What the bot posted in the channel after the command. */
	async function run(
		channel: FakeChannel,
		user: FakeUser,
		cmd: string,
	): Promise<string[]> {
		return (await postsAnswering(t.discord, channel, user, cmd)).map((c) =>
			t.discord.redact(c.body.content ?? ""),
		);
	}

	async function slash(channel: FakeChannel, user: FakeUser, name: string) {
		const ix = t.discord.slashCommand(channel, user, name);
		return t.discord.redact(await t.discord.waitForInteractionResponse(ix));
	}

	return { setup, run, slash };
}

describe("debug commands", () => {
	const t = useBot({ owners: [HOSTER_ID] });
	const { setup, run } = harness(t);

	it("success and error answer with their marker", async () => {
		const s = setup();
		expect(await run(s.general, s.member, "ip!success")).toEqual([
			"<:success:0> success",
		]);
		expect(await run(s.general, s.member, "ip!error")).toEqual([
			"<:error:0> failure",
		]);
	});

	it("the bot owner's commands refuse everyone else", async () => {
		const s = setup();
		for (const [cmd, name] of [
			["ip!restart", "restart"],
			["ip!setautodeletelimit 1 5", "setautodeletelimit"],
		])
			expect(await run(s.general, s.owner, cmd!)).toEqual([
				`<:error:0> Only inter·punct's owner can use \`ip!${name}\`.`,
			]);
	});

	it("setautodeletelimit sets another server's rule limit", async () => {
		const s = setup();
		const other = setup();
		expect(
			await run(
				s.general,
				s.hoster,
				`ip!setautodeletelimit ${other.guild.id} 5`,
			),
		).toEqual([
			"<:success:0> Autodelete limit for [<guild:test guild>] updated from [30] to [5]",
		]);
		const [row] = await t.bot.query(
			"select autodelete_limit from guilds where id = ?",
			[other.guild.id],
		);
		expect(row.autodelete_limit).toBe(5);
	});

	it("setautodeletelimit takes only a server id", async () => {
		const s = setup();
		const [answer] = await run(
			s.general,
			s.hoster,
			"ip!setautodeletelimit notaserver 5",
		);
		expect(answer).toContain("<:error:0>");
		const rows = await t.bot.query(
			"select autodelete_limit from guilds where id = ?",
			["notaserver"],
		);
		expect(rows).toEqual([]);
	});

	it("setautodeletelimit takes a whole number, 1 or more", async () => {
		const s = setup();
		const other = setup();
		for (const limit of ["-1", "2.5", "0"]) {
			const [answer] = await run(
				s.general,
				s.hoster,
				`ip!setautodeletelimit ${other.guild.id} ${limit}`,
			);
			expect(answer, limit).toContain("<:error:0>");
		}
		const rows = await t.bot.query(
			"select autodelete_limit from guilds where id = ?",
			[other.guild.id],
		);
		expect(rows.map((r) => r.autodelete_limit)).not.toContain(-1);
		expect(rows.map((r) => r.autodelete_limit)).not.toContain(2.5);
		expect(rows.map((r) => r.autodelete_limit)).not.toContain(0);
	});
});

describe("the old log commands", () => {
	const t = useBot();
	const { setup, run } = harness(t);

	it("all say logging is gone, to anyone, and change nothing", async () => {
		const s = setup();
		// logging on, from before it was removed
		await t.bot.query(
			"insert into guilds (id, prefix, logging) values (?, 'ip!', 'true')",
			[s.guild.id],
		);
		const gone =
			"isn't a command anymore. inter·punct stopped keeping message logs when Discord's rules for them changed, so there's nothing to download, reset or turn on or off. If you need a message log, another bot can keep one.";
		expect(await run(s.general, s.owner, "ip!downloadLog")).toEqual([
			`\`ip!downloadlog\` ${gone}`,
		]);
		expect(await run(s.general, s.owner, "ip!resetlog")).toEqual([
			`\`ip!resetlog\` ${gone}`,
		]);
		expect(await run(s.general, s.member, "ip!log reset")).toEqual([
			`\`ip!log reset\` ${gone}`,
		]);
		expect(await run(s.general, s.owner, "ip!log disable")).toEqual([
			`\`ip!log disable\` ${gone}`,
		]);
		const [row] = await t.bot.query<{ logging: string }>(
			"select logging from guilds where id = ?",
			[s.guild.id],
		);
		expect(row!.logging).toBe("true");
	});
});

describe("warn eventually", () => {
	const t = useBot({ timerScale: 50 });
	const { setup, run } = harness(t);

	it("shows typing, then warns", async () => {
		const s = setup();
		const start = t.discord.mark();
		expect(await run(s.general, s.member, "ip!warn eventually")).toEqual([
			"<:warning:0> warning",
		]);
		expect(
			t.discord
				.callsSince(start, (c) => c.method !== "GET")
				.map((c) => c.route),
		).toEqual([
			"POST /channels/:channel/typing",
			"POST /channels/:channel/messages",
		]);
	});
});

describe("/diagnose", () => {
	const t = useBot();
	const { setup, slash } = harness(t);

	it("points to /ticket when tickets are set up", async () => {
		const s = setup();
		// a welcome message set in the /ticket panel: the ticket setting exists
		await t.bot.query(
			"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
			[s.guild.id, JSON.stringify({ welcome: "Hi there" })],
		);
		// once the bot has read the commands' ids, /ticket is a mention
		await t.bot.waitForEvent({ event: "slashIdsRead" });
		const r = await slash(s.general, s.member, "diagnose");
		// only for whoever asked, with the tickets page's Open beside its card
		expect(r.data.flags & 64).toBe(64);
		expect(JSON.stringify(r.data.components)).toContain(
			'"label":"Open Tickets"',
		);
		expect(textOf(r.data)).toMatchInlineSnapshot(`
			"## Diagnostics
			### Tickets
			</ticket:<id>> says whether tickets work and what's missing.
			### Support server
			If you need help with the bot, ask on [the support server](<https://interpunct.info/support>).
			-# Server ID \`<guild:test guild>\` · shard 0"
		`);
	});
});

describe("what the bot lacks in the channel", () => {
	const t = useBot();

	it("test and /diagnose list the permissions it doesn't have there", async () => {
		const guild = t.discord.createGuild({
			botPermissions:
				Perm.ViewChannel |
				Perm.SendMessages |
				Perm.ReadMessageHistory |
				Perm.EmbedLinks,
		});
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		await t.bot.waitForEvent({ event: "slashIdsRead" });
		const start = t.discord.mark();
		t.discord.userSends(general, member, "ip!test");
		await t.discord.waitForBotMessage(general, { after: start });
		const test = t.discord.botMessagesIn(general).at(-1)!;
		expect(t.discord.redact(textOf(test))).toMatchInlineSnapshot(`
			"<:warning:0> inter·punct is online and can reply here.
			In this channel inter·punct doesn't have:
			- **Manage Messages**, for autodelete and purge
			-# Give them to inter·punct's role in Server Settings → Roles, or in this channel's permissions."
		`);
		const diagnose = await t.discord.waitForInteractionResponse(
			t.discord.slashCommand(general, member, "diagnose"),
		);
		expect(t.discord.redact(textOf(diagnose.data))).toMatchInlineSnapshot(`
			"## Diagnostics
			### This channel
			In this channel inter·punct doesn't have:
			- **Manage Messages**, for autodelete and purge
			-# Give them to inter·punct's role in Server Settings → Roles, or in this channel's permissions.
			### Support server
			If you need help with the bot, ask on [the support server](<https://interpunct.info/support>).
			-# Server ID \`<guild:test guild>\` · shard 0"
		`);
	});

	it("in a channel where it can only see: every permission its commands need, each with what it's for", async () => {
		const guild = t.discord.createGuild({
			botPermissions: Perm.ViewChannel,
		});
		// what @everyone may do here is taken from the bot too
		const general = guild.addChannel("general", {
			overwrites: [
				{
					id: t.discord.botUser.id,
					type: 1,
					allow: 0n,
					deny:
						Perm.SendMessages |
						Perm.EmbedLinks |
						Perm.AddReactions |
						Perm.ReadMessageHistory,
				},
			],
		});
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		await t.bot.waitForEvent({ event: "slashIdsRead" });
		const diagnose = await t.discord.waitForInteractionResponse(
			t.discord.slashCommand(general, member, "diagnose"),
		);
		expect(t.discord.redact(textOf(diagnose.data))).toMatchInlineSnapshot(`
			"## Diagnostics
			### This channel
			In this channel inter·punct doesn't have:
			- **Send Messages**, to answer text commands
			- **Embed Links**, for link previews and some replies
			- **Add Reactions**, for games and tickets' reactions
			- **Read Message History**, to reply to messages
			- **Manage Messages**, for autodelete and purge
			-# Give them to inter·punct's role in Server Settings → Roles, or in this channel's permissions.
			### Support server
			If you need help with the bot, ask on [the support server](<https://interpunct.info/support>).
			-# Server ID \`<guild:test guild>\` · shard 0"
		`);
	});
});
