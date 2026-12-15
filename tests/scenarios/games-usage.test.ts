// The usage counters the games add to (src/observability/command-usage.ts): which names their commands and
// buttons are counted under. These names must stay the same, or the counts from before and
// after the games' move to the framework aren't comparable (plans/framework.md §2.10).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { rowsOf } from "../harness/layout";
import { type FakeMessage, type FakeUser } from "../harness/fake-discord";

type Totals = Map<string, number>;

describe("games' usage counters", () => {
	const t = useBot({ env: { INTERPUNCT_USAGE_FLUSH_SECONDS: "1" } });

	async function totals(): Promise<Totals> {
		const rows = await t.bot.query<{
			metric: string;
			key: string;
			count: number;
		}>("select metric, key, count from usage_daily");
		const out: Totals = new Map();
		for (const r of rows) {
			if (r.metric.endsWith("_30d")) continue;
			const k = r.metric + " " + r.key;
			out.set(k, (out.get(k) ?? 0) + Number(r.count));
		}
		return out;
	}

	/** Totals once the bot has flushed everything done so far (it flushes every second). */
	async function settled(): Promise<Totals> {
		await new Promise((r) => setTimeout(r, 1500));
		return await totals();
	}

	function growth(before: Totals, after: Totals): Record<string, number> {
		const out: [string, number][] = [];
		for (const [k, v] of after) {
			const d = v - (before.get(k) ?? 0);
			if (d) out.push([k, d]);
		}
		return Object.fromEntries(out);
	}

	async function click(msg: FakeMessage, user: FakeUser, customId: string) {
		const ix = t.discord.clickButton(msg, user, customId);
		return await t.discord.waitForInteractionResponse(ix);
	}

	it("game commands, slash forms and buttons", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.makeUser("alice");
		const bob = t.discord.makeUser("bob");
		guild.addMember(alice);
		guild.addMember(bob);
		t.discord.deliverGuild(guild);
		const before = await settled();

		let mark = t.discord.mark();
		t.discord.userSends(general, alice, "ip!ttt");
		await t.discord.waitForBotMessage(general, { after: mark });
		const ttt = t.discord.botMessagesIn(general).at(-1)!;
		const join = rowsOf(ttt)[0]!.components[0].custom_id;
		const lobby = t.discord.olderRender(ttt);
		await click(ttt, bob, join);
		await click(lobby, bob, join); // stale

		mark = t.discord.mark();
		const slash = t.discord.slashCommand(general, alice, "play", [
			{ type: 3, name: "game", value: "connect4" },
		]);
		await t.discord.waitForInteractionResponse(slash);
		await t.discord.waitForBotMessage(general, { after: mark });

		// rock paper scissors is posted in the channel, like the other games
		mark = t.discord.mark();
		const rps = t.discord.slashCommand(general, alice, "play", [
			{ type: 3, name: "game", value: "rock_paper_scissors" },
		]);
		await t.discord.waitForInteractionResponse(rps);
		await t.discord.waitForBotMessage(general, { after: mark });
		const rpsMsg = t.discord.botMessagesIn(general).at(-1)!;
		await click(rpsMsg, bob, rowsOf(rpsMsg)[0]!.components[0].custom_id);

		mark = t.discord.mark();
		t.discord.userSends(general, alice, "ip!help2");
		await t.discord.waitForBotMessage(general, { after: mark });
		const help2 = t.discord.botMessagesIn(general).at(-1)!;
		await click(
			help2,
			bob,
			(help2.components as any[])[0].components[0].custom_id,
		);

		await new Promise((r) => setTimeout(r, 2500));
		expect(growth(before, await totals())).toMatchSnapshot();
	});
});
