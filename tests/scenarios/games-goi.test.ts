// Getting Over It (games/getting-over-it): a climb whose every move has a random outcome,
// played with seeded outcomes so a climb is the same on every run.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { pressComponent } from "../harness/conversation";
import { idOf, labelRows, rowsOf, textOf } from "../harness/layout";

describe("goi (Getting Over It), with seeded outcomes", () => {
	// each server's outcomes come from this seed, in order
	const t = useBot({ env: { INTERPUNCT_TEST_RANDOM_SEED: "1" } });

	it("a climb to the couch, whose fling drops you down the stairs to the slide's house", async () => {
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
		// on the couch, from which ↑ can fling you all the way down the stairs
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
			<:skyblue:0><:slidehouseroof:0><:slidehouseroof:0><:slidehouseroof:0>
			<:slidesecbg:0><:window1:0><:normalcharacter:0><:slidehousebg:0>
			<:poolstairs:0><:slidehousefloor:0><:slidehousefloor:0><:slidehousefloor:0>
			<:skyblue:0><:skyblue:0><:skyblue:0><:skyblue:0>
			-# 75 - *You pull up and fail to grab the toilet and bounce back to the couch.*
			-# 76 - *You smack your hammer into the couch wall and pull yourself back up to the couch.*
			-# 77 - *You smack your hammer into the couch wall and pull yourself back up to the couch.*
			-# 78 - *You smack your hammer into the couch wall and pull yourself back up to the couch.*
			-# 79 - *You pogo up from the couch and fling yourself all the way down the stairs.*
			-# <@<user:alice>> climbs: press an arrow to move."
		`);
		expect(labelRows(rows)).toMatchInlineSnapshot(`
			[
			  "← | ↑ | →",
			]
		`);
	});
});
