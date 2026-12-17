// Getting Over It (games/getting-over-it): a climb whose every move has a random outcome,
// played with seeded outcomes so a climb is the same on every run. A few outcomes in goi.json
// go to a level it doesn't have; the game then says so and its arrows stop.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { pressComponent } from "../harness/conversation";
import { buttonsOf, idOf, labelRows, rowsOf, textOf } from "../harness/layout";

describe("goi (Getting Over It), with seeded outcomes", () => {
	// each server's outcomes come from this seed, in order
	const t = useBot({ env: { INTERPUNCT_TEST_RANDOM_SEED: "1" } });

	it("a move that falls to a level goi.json doesn't have: the game says so, and its arrows stop", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = guild.addUser("alice");
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		t.discord.userSends(general, alice, "ip!goi");
		const call = await t.discord.waitForBotMessage(general, {
			after: start,
		});
		const msg = t.discord.botMessagesIn(general).at(-1)!;
		// the arrows pressed, in order (l ←, u ↑, r →): with this seed, the climb ends
		// on the couch, from which ↑ can fling you to "furnihouse"
		const climb =
			"lllruuuuluuuuuuuuuuuuuuuuuuuuuuuuuuuululululululuuruuulluullullluulurruuururrru";
		const ARROWS = { l: "←", u: "↑", r: "→" } as const;
		let rows = rowsOf(call.body);
		let text = "";
		for (const step of climb) {
			const r = await pressComponent(
				t.discord,
				msg,
				alice,
				idOf(rows, ARROWS[step as keyof typeof ARROWS]),
			);
			expect(r.type).toBe(7);
			rows = rowsOf(r.data);
			text = t.discord.redact(textOf(r.data));
		}
		expect(text).toMatchInlineSnapshot(`
			"### Getting Over It
			Level \`furnihouse\` doesn't exist.
			-# 75 - *You pull up and fail to grab the toilet and bounce back to the couch.*
			-# 76 - *You smack your hammer into the couch wall and pull yourself back up to the couch.*
			-# 77 - *You smack your hammer into the couch wall and pull yourself back up to the couch.*
			-# 78 - *You smack your hammer into the couch wall and pull yourself back up to the couch.*
			-# 79 - *You pogo up from the couch and fling yourself all the way down the stairs.*
			-# <@<user:alice>> climbs: press an arrow to move."
		`);
		expect(labelRows(rows)).toEqual(["←(off) | ↑(off) | →(off)"]);
		expect(buttonsOf(rows).every((b) => b.disabled)).toBe(true);
	});
});
