// Autodelete in a channel where the bot lost Manage Messages (src/bot/features/autodelete/pause.ts): after
// 5 denials in a row over at least 5 minutes the rule pauses in that channel (no more REST
// calls, pending deletes canceled), the autodelete panel says so, and it resumes by itself once
// the permission is back. Timers run 300× faster: the 5-minute window takes 1 s.

import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import {
	addRuleSteps,
	storedDeleteRule,
	storedRules,
	type RuleParts,
} from "../harness/features/autodelete";
import { ROUTES } from "../../sim/fake-discord/route-names";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeGuild,
	type FakeUser,
} from "../../sim/fake-discord";
import { lastMessage, panelSession, play } from "../harness/features/panels";
import { sleep } from "../../src/lib/sleep";

const SCALE = 300;
const WINDOW_MS = (5 * 60 * 1000) / SCALE;

describe("autodelete without permission", () => {
	const t = useBot({
		timerScale: SCALE,
	});

	function setup() {
		const guild = t.discord.createGuild();
		const config = guild.addChannel("config");
		const auto = guild.addChannel("auto");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		const session = panelSession(t.discord, guild);
		const botRole = guild.botRole;
		return {
			guild,
			config,
			auto,
			member,
			owner: guild.owner,
			session,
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
	type S = ReturnType<typeof setup>;
	async function addRule(s: S, rule: RuleParts) {
		await play(s.session, [
			{ as: "owner", in: "config", slash: "autodelete" },
			...addRuleSteps(rule),
		]);
	}
	/** The autodelete panel, opened again. */
	async function panel(s: S): Promise<string> {
		await play(s.session, [
			{ as: "owner", in: "config", slash: "autodelete" },
		]);
		return lastMessage(s.session, "config", "owner");
	}
	const deletesIn = (channel: FakeChannel, after: number) =>
		t.discord.callsSince(
			after,
			(c) =>
				c.route === ROUTES.deleteMessage &&
				c.params.channel === channel.id,
		);
	async function errors(guild: FakeGuild) {
		return await t.bot.query(
			"select source, message from error_reports where guild_id = ?",
			[guild.id],
		);
	}
	/** Send `n` messages in `channel`, 60 ms apart. */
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
	/**
	 * Waits until the denial window that began when the bot handled the first denial (after
	 * `firstDenialAt`, a Date.now() from before it was sent) is over, with a margin.
	 */
	async function outlastWindow(firstDenialAt: number) {
		await sleep(firstDenialAt + WINDOW_MS + 300 - Date.now());
	}

	it("pauses after repeated denials, shows it in the list, resumes when the permission is back", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], after: "1s" });
		s.revoke();
		await t.discord.eventsHandled();

		// before the threshold: still tried (the permission might come back), expected failures
		let start = t.discord.mark();
		const firstDenialAt = Date.now();
		await sendMany(s.auto, s.member, 5, "denied");
		await t.discord.waitForCall(
			(c) => c.route === ROUTES.deleteMessage && c.status === 403,
			{ after: start },
		);
		await vi.waitFor(() =>
			expect(deletesIn(s.auto, start).map((c) => c.status)).toEqual([
				403, 403, 403, 403, 403,
			]),
		);

		// the window has passed: the next denial pauses the rule
		await outlastWindow(firstDenialAt);
		start = t.discord.mark();
		const mark = t.bot.events().length;
		await sendMany(s.auto, s.member, 4, "paused");
		await t.bot.waitForEvent(
			{ event: "autodeletePaused" },
			{ timeout: 5000, from: mark },
		);
		// every message is handled, and no delete was queued for them
		await t.discord.barrier(s.auto);
		expect(
			await t.bot.query(
				"select id from timed_events where guild_id = ? and status = 'NEW'",
				[s.guild.id],
			),
		).toEqual([]);
		expect(deletesIn(s.auto, start)).toEqual([]);
		expect(await errors(s.guild)).toEqual([]);

		expect(await panel(s)).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autodelete):
			  ## 🗑️ Autodelete
			  -# 1 rule · ⏸️ 1 paused
			  #auto · after 1 second
			  -# Every message
			  ⏸️ Paused in #auto: messages there couldn't be deleted, so the rule stopped trying. Give @inter·punct **Manage Messages** there, and the rule starts again with the next message
			  [‹ All settings]
			  [Edit]
			  [➕ Add a rule]"
		`);

		// permission back: the card says the rule is paused in #auto and that I can delete
		// there now, until the next match resumes it
		s.restore();
		await t.discord.eventsHandled();
		expect(await panel(s)).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autodelete):
			  ## 🗑️ Autodelete
			  -# 1 rule · ⏸️ 1 paused
			  #auto · after 1 second
			  -# Every message
			  ⏸️ Paused in #auto, where messages couldn't be deleted. They can be now: the rule starts again with the next message there
			  [‹ All settings]
			  [Edit]
			  [➕ Add a rule]"
		`);
		start = t.discord.mark();
		const back = t.discord.userSends(s.auto, s.member, "back");
		const del = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteMessage &&
				c.params.message === back.id,
			{ after: start, timeout: 5000 },
		);
		expect(del.status).toBe(204);
		await sleep(100);
		const resumed = await panel(s);
		expect(resumed).not.toContain("Can't delete");
		expect(resumed).not.toContain("Paused");
	}, 30_000);

	it("a short permission blip pauses nothing", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], after: "1s" });
		s.revoke();
		await t.discord.eventsHandled();
		const firstDenialAt = Date.now();
		await sendMany(s.auto, s.member, 6, "blip");
		s.restore();
		await t.discord.eventsHandled();
		t.discord.userSends(s.auto, s.member, "allowed again");
		// past the blip's window: had the count not started over, the next denials would pause
		await outlastWindow(firstDenialAt);
		s.revoke();
		await t.discord.eventsHandled();
		const start = t.discord.mark();
		await sendMany(s.auto, s.member, 2, "after");
		// the count started over: still tried, not paused
		await vi.waitFor(() =>
			expect(deletesIn(s.auto, start).map((c) => c.status)).toEqual([
				403, 403,
			]),
		);
		s.restore();
		await t.discord.eventsHandled();
		expect(await panel(s)).not.toContain("Can't delete");
	}, 30_000);

	it("pausing cancels the channel's pending deletes", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], after: "10m" });
		s.revoke();
		await t.discord.eventsHandled();
		const firstDenialAt = Date.now();
		await sendMany(s.auto, s.member, 5, "pending");
		const pending = async () =>
			(
				await t.bot.query<{ status: string }>(
					"select status from timed_events where guild_id = ? order by id",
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
		await outlastWindow(firstDenialAt);
		const mark = t.bot.events().length;
		t.discord.userSends(s.auto, s.member, "trips it");
		await t.bot.waitForEvent(
			{ event: "autodeletePaused", canceled: 5 },
			{ timeout: 5000, from: mark },
		);
		expect(await pending()).toEqual([
			"CANCELED",
			"CANCELED",
			"CANCELED",
			"CANCELED",
			"CANCELED",
		]);
	}, 30_000);

	it("the bot's own message in a paused channel is deleted and leaves the rule paused", async () => {
		const s = setup();
		s.revoke();
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?) on conflict (id) do update set autodelete = excluded.autodelete",
			[
				s.guild.id,
				JSON.stringify({
					rules: [
						storedDeleteRule(1, 1000, {
							channels: [s.auto.id],
							pausedIn: [s.auto.id],
						}),
					],
					nextId: 2,
				}),
			],
		);
		// the role update: the bot can't delete others' messages in #auto
		await t.discord.eventsHandled();
		const start = t.discord.mark();
		// the bot answers in #auto: its own message matches the rule
		t.discord.userSends(s.auto, s.member, "ip!invite");
		await t.discord.waitForBotMessage(s.auto, { after: start });
		// its own message needs no permission: deleted after the rule's second
		const del = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteMessage &&
				c.params.channel === s.auto.id,
			{ after: start, timeout: 5000 },
		);
		expect(del.status).toBe(204);
		// the bot still can't delete the member's messages there: still paused
		expect(await storedRules(t.bot, s.guild.id)).toEqual([
			storedDeleteRule(1, 1000, {
				channels: [s.auto.id],
				pausedIn: [s.auto.id],
			}),
		]);
	});
});
