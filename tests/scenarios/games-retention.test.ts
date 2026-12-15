import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { rowsOf } from "../harness/layout";

// Game boards and the framework's other persistent components (`elements`) aren't tied to a
// server: a row untouched for 90 days is deleted (src/jobs/retention.ts, at startup on shard 0
// and then daily). Every interaction refreshes `last_used`; a button on a purged game says
// it stopped working.
const DAY = 24 * 60 * 60 * 1000;
const OLD = 900001; // untouched for 91 days: purged at startup
const RECENT = 900002; // untouched for 89 days: kept
const gameId = (n: number) => n.toString(36).padStart(7, "0");
// the stored row is of another kind: an existing game answers "no longer active" without
// needing a real board
const staleButton = (n: number) => `#0#GAME|${gameId(n)}|TTT|0|x`;

describe("games retention", () => {
	const t = useBot({
		beforeStart: async (query) => {
			await query(
				"insert into elements (id, kind, stage, state, last_used) values (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)",
				[
					OLD,
					"X",
					0,
					"{}",
					Date.now() - 91 * DAY,
					RECENT,
					"X",
					0,
					"{}",
					Date.now() - 89 * DAY,
				],
			);
		},
	});

	const lastUsed = async (id: number) =>
		(
			await t.bot.query<{ last_used: string | number }>(
				`select last_used from elements where id = ?`,
				[id],
			)
		).map((r) => Number(r.last_used))[0];

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, member };
	}

	it("elements unused for 90 days are purged at startup, newer ones are kept", async () => {
		await t.bot.waitForEvent({ event: "elementsPurged", count: 1 });
		// the two stored before the start (other tests make elements of their own)
		const ids = await t.bot.query<{ id: string | number }>(
			"select id from elements where id in (?, ?) order by id",
			[OLD, RECENT],
		);
		expect(ids.map((r) => Number(r.id))).toEqual([RECENT]);
	});

	it("a button on a purged game says it stopped working after 90 days", async () => {
		const s = setup();
		const msg = t.discord.botMessageWith(s.general, [staleButton(OLD)]);
		const res = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, s.member, staleButton(OLD)),
		);
		expect(res.data.content).toBe(
			"<:error:0> These buttons stopped working because nobody used them for 90 days. Use the command again to get new ones.",
		);
	});

	it("any interaction with a game refreshes last_used", async () => {
		const s = setup();
		const before = Date.now();
		const msg = t.discord.botMessageWith(s.general, [staleButton(RECENT)]);
		const res = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, s.member, staleButton(RECENT)),
		);
		expect(res.data.content).toBe(
			"<:error:0> This message is out of date, and I couldn't update it. Use the command again to get a new one.",
		);
		expect(await lastUsed(RECENT)).toBeGreaterThanOrEqual(before);
	});

	it("a new game records last_used, and playing it refreshes it", async () => {
		const s = setup();
		const opponent = t.discord.createUser("opponent");
		s.guild.addMember(opponent);
		const before = Date.now();
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!connect4");
		const call = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		const rows = await t.bot.query<{
			id: number;
			last_used: string | number;
		}>(
			"select id, last_used from elements where id not in (?, ?) order by id desc limit 1",
			[OLD, RECENT],
		);
		expect(Number(rows[0]!.last_used)).toBeGreaterThanOrEqual(before);
		await t.bot.query("update elements set last_used = ? where id = ?", [
			before - 50 * DAY,
			rows[0]!.id,
		]);

		const join = rowsOf(call.body)
			.flatMap((r) => r.components as { custom_id?: string }[])
			.find((c) => c.custom_id?.endsWith("|join"))!.custom_id!;
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		const res = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, opponent, join),
		);
		expect(res.type).toBe(7);
		expect(await lastUsed(rows[0]!.id)).toBeGreaterThanOrEqual(before);
	});
});
