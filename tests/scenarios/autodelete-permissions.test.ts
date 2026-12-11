// Autodelete in a channel where the bot lost Manage Messages (src/bot/features/autodelete/pause.ts): after
// 5 denials in a row over at least 5 minutes the rule pauses in that channel (no more REST
// calls, pending deletes canceled), `autodelete list` says so, and it resumes by itself once
// the permission is back. Timers run 60× faster: the 5-minute window takes 5 s.

import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeGuild,
	type FakeUser,
} from "../harness/fake-discord";

const DELETE_ROUTE = "DELETE /channels/:channel_id/messages/:message_id";
const WINDOW_MS = (5 * 60 * 1000) / 60;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("autodelete without permission", () => {
	const t = useBot({ timerScale: 60 });

	function setup() {
		const guild = t.discord.createGuild();
		const config = guild.addChannel("config");
		const auto = guild.addChannel("auto");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		return {
			guild,
			config,
			auto,
			member,
			owner: guild.owner,
			revoke: () =>
				guild.setRolePermissions(
					botRole,
					ALL_PERMISSIONS &
						~Perm.Administrator &
						~Perm.ManageMessages,
				),
			restore: () =>
				guild.setRolePermissions(
					botRole,
					ALL_PERMISSIONS & ~Perm.Administrator,
				),
		};
	}
	async function say(
		channel: FakeChannel,
		user: FakeUser,
		text: string,
	): Promise<string> {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		return t.discord.redact(
			(await t.discord.waitForBotMessage(channel, { after: start })).body
				.content as string,
		);
	}
	const deletesIn = (channel: FakeChannel, after: number) =>
		t.discord.callsSince(
			after,
			(c) =>
				c.route === DELETE_ROUTE && c.params.channel_id === channel.id,
		);
	async function errors(guild: FakeGuild) {
		return await t.bot.query(
			"select source, message from error_reports where guild = ?",
			[guild.id],
		);
	}
	/** Send `n` messages in `channel`, waiting for the bot to handle each. */
	async function sendMany(
		channel: FakeChannel,
		user: FakeUser,
		n: number,
		label: string,
	) {
		const msgs = [];
		for (let i = 0; i < n; i++) {
			msgs.push(t.discord.userSends(channel, user, `${label} ${i}`));
			await sleep(60);
		}
		return msgs;
	}

	it("pauses after repeated denials, shows it in the list, resumes when the permission is back", async () => {
		const s = setup();
		await say(
			s.config,
			s.owner,
			`ip!autodelete add 1s channel <#${s.auto.id}>`,
		);
		s.revoke();
		await sleep(100);

		// before the threshold: still tried (the permission might come back), expected failures
		let start = t.discord.mark();
		await sendMany(s.auto, s.member, 5, "denied");
		await t.discord.waitForCall(
			(c) => c.route === DELETE_ROUTE && c.status === 403,
			{ after: start },
		);
		await sleep(300);
		expect(deletesIn(s.auto, start).map((c) => c.status)).toEqual([
			403, 403, 403, 403, 403,
		]);

		// the window has passed: the next denial pauses the rule
		await sleep(WINDOW_MS + 500);
		start = t.discord.mark();
		const mark = t.bot.output().length;
		await sendMany(s.auto, s.member, 4, "paused");
		await t.bot.waitForOutput(
			/\[autodelete\] no permission to delete, rule paused/,
			5000,
			mark,
		);
		await sleep(1000); // well past the 1 s rule
		expect(deletesIn(s.auto, start)).toEqual([]);
		expect(await errors(s.guild)).toEqual([]);

		expect(await say(s.config, s.owner, "ip!autodelete list"))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>,  Autodelete Rules:
			\`ip!autodelete remove 1\` - Remove messages in <#<channel:auto>> after 1 second
			  ⏸ Paused in <#<channel:auto>>: inter·punct needs the **Manage Messages** permission there. It resumes by itself with the next matching message once it has it."
		`);

		// permission back: the next match resumes the rule
		s.restore();
		await sleep(100);
		start = t.discord.mark();
		const back = t.discord.userSends(s.auto, s.member, "back");
		const del = await t.discord.waitForCall(
			(c) => c.route === DELETE_ROUTE && c.params.message_id === back.id,
			{ after: start, timeout: 5000 },
		);
		expect(del.status).toBe(204);
		expect(
			await say(s.config, s.owner, "ip!autodelete list"),
		).not.toContain("Paused");
	}, 30_000);

	it("a short permission blip pauses nothing", async () => {
		const s = setup();
		await say(
			s.config,
			s.owner,
			`ip!autodelete add 1s channel <#${s.auto.id}>`,
		);
		s.revoke();
		await sleep(100);
		await sendMany(s.auto, s.member, 6, "blip");
		s.restore();
		await sleep(100);
		t.discord.userSends(s.auto, s.member, "allowed again");
		await sleep(WINDOW_MS + 500);
		s.revoke();
		await sleep(100);
		const start = t.discord.mark();
		await sendMany(s.auto, s.member, 2, "after");
		await sleep(500);
		// the count started over: still tried, not paused
		expect(deletesIn(s.auto, start).map((c) => c.status)).toEqual([
			403, 403,
		]);
		expect(
			await say(s.config, s.owner, "ip!autodelete list"),
		).not.toContain("Paused");
	}, 30_000);

	it("pausing cancels the channel's pending deletes", async () => {
		const s = setup();
		await say(
			s.config,
			s.owner,
			`ip!autodelete add 10m channel <#${s.auto.id}>`,
		);
		s.revoke();
		await sleep(100);
		await sendMany(s.auto, s.member, 5, "pending");
		const pending = async () =>
			(
				await t.bot.query<{ status: string }>(
					"select status from timed_events_at2 where for_guild = ? order by id",
					[s.guild.id],
				)
			).map((r) => r.status);
		// each message's delete is queued (written) after the bot has read it
		await vi.waitFor(async () =>
			expect(await pending()).toEqual([
				"NEW",
				"NEW",
				"NEW",
				"NEW",
				"NEW",
			]),
		);
		await sleep(WINDOW_MS + 500);
		const mark = t.bot.output().length;
		t.discord.userSends(s.auto, s.member, "trips it");
		await t.bot.waitForOutput(
			/\[autodelete\] no permission to delete, rule paused .*canceled=5/,
			5000,
			mark,
		);
		expect(await pending()).toEqual([
			"CANCELED",
			"CANCELED",
			"CANCELED",
			"CANCELED",
			"CANCELED",
		]);
	}, 30_000);
});
