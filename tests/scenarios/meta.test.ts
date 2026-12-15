// Small commands that misc.test.ts doesn't cover: the test/debug replies, the bot
// owner's commands and /diagnose's ticket hint.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import type { FakeChannel, FakeUser } from "../harness/fake-discord";
import { postsAnswering } from "../harness/helpers";

const HOSTER_ID = "900000000000000001";

function harness(t: ReturnType<typeof useBot>) {
	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		const hoster: FakeUser = {
			...t.discord.makeUser("hoster"),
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
			"<@<user:member>>, <:success:0> success",
		]);
		expect(await run(s.general, s.member, "ip!error")).toEqual([
			"<@<user:member>>, <:error:0> failure",
		]);
	});

	it("the bot owner's commands refuse everyone else", async () => {
		const s = setup();
		for (const [cmd, name] of [
			["ip!restart", "restart"],
			["ip!setautodeletelimit 1 5", "setautodeletelimit"],
		])
			expect(await run(s.general, s.owner, cmd!)).toEqual([
				`<@<user:owner>>, <:error:0> Only the bot's owner can use \`ip!${name}\`.`,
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
			"<@<id>>, <:success:0> Autodelete limit for [<guild:test guild>] updated from [30] to [5]",
		]);
		const [row] = await t.bot.query(
			"select autodelete_limit from guilds where id = ?",
			[other.guild.id],
		);
		expect(row.autodelete_limit).toBe(5);
	});

	it("setautodeletelimit takes a whole number, 0 or more", async () => {
		const s = setup();
		const other = setup();
		for (const limit of ["-1", "2.5"]) {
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
	});

	it("KNOWN BUG: setautodeletelimit 0 says it worked, but the limit stays the default", async () => {
		const s = setup();
		const other = setup();
		const [answer] = await run(
			s.general,
			s.hoster,
			`ip!setautodeletelimit ${other.guild.id} 0`,
		);
		expect(answer).toContain("updated from [30] to [0]");
		// 0 is read as unset: the next change still says 30 was in force
		const [again] = await run(
			s.general,
			s.hoster,
			`ip!setautodeletelimit ${other.guild.id} 5`,
		);
		expect(again).toContain("updated from [30] to [5]");
	});
});

describe("log aliases", () => {
	const t = useBot();
	const { setup, run } = harness(t);

	it("downloadLog and resetLog are log download and log reset", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!downloadLog")).toEqual([
			"<@<user:owner>>, <:error:0> Logging has been removed from interpunctbot due to discord policy changes. Please disable logging on your server. If you need this functionality, please find a different bot that can provide it or ask me in the support server: <https://interpunct.info/support>",
		]);
		expect(await run(s.general, s.owner, "ip!resetlog")).toEqual([
			"<@<user:owner>>, <:error:0> Logging is not enabled on your server",
		]);
		expect(await run(s.general, s.member, "ip!log reset")).toEqual([
			"<@<user:member>>, <:error:0> You need the **Manage Server** permission to use `ip!log reset`.",
		]);
	});
	it("log reset on a server that still has logging on says there are no logs to reset", async () => {
		const s = setup();
		// logging on, from before it was removed
		await t.bot.query(
			"insert into guilds (id, prefix, logging) values (?, 'ip!', 'true')",
			[s.guild.id],
		);
		expect(await run(s.general, s.owner, "ip!log reset")).toEqual([
			"<@<user:owner>>, <:error:0> There are no logs to reset: message logging was removed. To turn the old setting off, use `ip!log disable`.",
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
			"<@<user:member>>, <:warning:0> warning",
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
		expect(r.data.content).toMatchInlineSnapshot(`
			"Diagnostics:
			Server ID: \`<guild:test guild>\` (shard id 0)

			Tickets:
			</ticket:<id>> says whether tickets work and what's missing

			Support server:
			If you need help with the bot, you can ask on the support server: <https://interpunct.info/support>"
		`);
	});
});
