// The debug "test" commands (success, error, warn, warn eventually, crash: debug/commands.ts)
// are fun: a server that turned fun off doesn't get them. With fun on, crash still makes an
// error report, which is fine for anyone to do.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import type { FakeChannel, FakeUser } from "../harness/fake-discord";
import { ROUTES } from "../harness/route-names";

const COMMANDS = [
	"ip!success",
	"ip!error",
	"ip!warn",
	"ip!warn eventually",
	"ip!crash",
];

describe("debug test commands need fun", () => {
	const t = useBot();

	async function setup(funOff: boolean) {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		if (funOff)
			await t.bot.query(
				"insert into guilds (id, prefix, fun_enabled) values (?, 'ip!', false)",
				[guild.id],
			);
		t.discord.deliverGuild(guild);
		return { guild, general, member };
	}

	async function first(channel: FakeChannel, user: FakeUser, text: string) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		const call = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.postMessage &&
				c.params.channel === channel.id,
			{ after: start, timeout: 8000 },
		);
		return t.discord.redact(call.body.content as string);
	}

	it("fun off: each is refused, and crash reports nothing", async () => {
		const s = await setup(true);
		for (const cmd of COMMANDS) {
			const answer = await first(s.general, s.member, cmd);
			expect(answer, cmd).toContain(
				"Fun commands and games are turned off",
			);
		}
		const reports = await t.bot.query(
			"select * from error_reports where guild_id = ?",
			[s.guild.id],
		);
		expect(reports).toHaveLength(0);
	});

	it("fun on: they answer, and crash makes an error report", async () => {
		t.bot.allowErrorLogs();
		const s = await setup(false);
		expect(await first(s.general, s.member, "ip!success")).toBe(
			"<@<user:member>>, <:success:0> success",
		);
		expect(await first(s.general, s.member, "ip!warn")).toContain(
			"warning",
		);
		await first(s.general, s.member, "ip!crash");
		await expect
			.poll(
				async () =>
					(
						await t.bot.query(
							"select * from error_reports where guild_id = ?",
							[s.guild.id],
						)
					).length,
			)
			.toBe(1);
	});
});
