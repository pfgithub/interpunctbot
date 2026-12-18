// A press on a persistent element that can't act (src/bot/framework/elements.ts): a
// button, select or modal from an older render, a custom_id whose message the element
// can't decode, a row that is gone, two presses at once, a game after a restart, and the
// games' old GAME|… ids. Such a press redraws the element's current state into the
// pressed message and does nothing else, so pressing again acts; it is refused only when
// there is nothing to redraw (the row is gone, the kind unknown, the state unreadable, or
// a modal not opened from a message). A panel whose stored state no longer fits is
// redrawn from its home page instead (ElementDef.home).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { idOf, textOf } from "../harness/layout";
import { allComponents, type Component } from "../../sim/flow/view";
import {
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
	shardOf,
	snowflake,
} from "../../sim/fake-discord";

/** Every component of a message, however deep. */
const componentsOf = (m: { components?: unknown[] }) =>
	allComponents((m.components ?? []) as Component[]);
/** an element custom_id's row id */
const rowOf = (id: string) =>
	parseInt(id.replace(/^#.+?#/, "").split("|")[2]!, 36);

describe("a press on an element that can't act", () => {
	const t = useBot({ extraFeatures: ["test"] });

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.createUser("alice");
		const bob = t.discord.createUser("bob");
		guild.addMember(alice);
		guild.addMember(bob);
		t.discord.deliverGuild(guild);
		return { guild, general, alice, bob };
	}

	async function post(channel: FakeChannel, user: FakeUser, text: string) {
		const mark = t.discord.mark();
		t.discord.userSends(channel, user, text);
		await t.discord.waitForBotMessage(channel, { after: mark });
		return t.discord.botMessagesIn(channel).at(-1)!;
	}
	const click = async (msg: FakeMessage, user: FakeUser, id: string) =>
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, user, id),
		);
	const shown = (r: { type: number; data: { content?: string } }) =>
		`${r.type} ${t.discord.redact(textOf(r.data))}`;

	it("a button from an older render", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwtest counter");
		const add = idOf(msg, "+1");
		// bob's client still shows this render after alice's press
		const bobsView = t.discord.olderRender(msg);
		expect(shown(await click(msg, s.alice, add))).toBe("7 **Count**: 1");
		expect(shown(await click(bobsView, s.bob, add))).toBe("7 **Count**: 1");
		const row = (
			await t.bot.query<{ stage: number }>(
				"select stage from elements where id = ?",
				[rowOf(add)],
			)
		)[0]!;
		expect(Number(row.stage)).toBe(1);
		// the redrawn buttons act
		expect(shown(await click(msg, s.bob, idOf(msg, "+1")))).toBe(
			"7 **Count**: 2",
		);
	});

	it("a custom_id whose message the element doesn't know", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwtest counter");
		// a button an older version put on the element's message
		const unknown = idOf(msg, "+1").replace(/\|a$/, "|zz");
		const old = t.discord.botMessageWith(s.general, [unknown]);
		expect(shown(await click(old, s.alice, unknown))).toBe(
			"7 **Count**: 0",
		);
	});

	it("a row that is gone, and a kind that isn't registered", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwtest counter");
		const add = idOf(msg, "+1");
		await t.bot.query("delete from elements where id = ?", [rowOf(add)]);
		expect(shown(await click(msg, s.alice, add))).toBe(
			"4 <:error:0> These buttons stopped working because nobody used them for 90 days. Use the command again to get new ones.",
		);
		// a button of a kind this version doesn't have
		const nokind = add.replace("|FWCOUNT|", "|NOSUCHKIND|");
		const old = t.discord.botMessageWith(s.general, [nokind]);
		expect(shown(await click(old, s.alice, nokind))).toBe(
			"4 <:error:0> This message is out of date, and inter·punct couldn't update it. Use the command again to get a new one.",
		);
	});

	it("a stored state the element can't render: refused and reported", async () => {
		t.bot.allowErrorLogs();
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwtest counter");
		const add = idOf(msg, "+1");
		await t.bot.query(
			"update elements set state = ?, stage = 3 where id = ?",
			["null", rowOf(add)],
		);
		expect(shown(await click(msg, s.alice, add))).toBe(
			"4 <:error:0> This message is out of date, and inter·punct couldn't update it. Use the command again to get a new one.",
		);
		await t.bot.waitForEvent({
			event: "errorReportSaved",
			guild: s.guild.id,
			source: "el:FWCOUNT",
		});
		const reports = await t.bot.query<{ source: string }>(
			"select source from error_reports where guild_id = ?",
			[s.guild.id],
		);
		expect(reports.map((r) => r.source)).toEqual(["el:FWCOUNT"]);
	});

	it("a panel whose stored state no longer fits (a deploy changed its shape): redrawn from its home page, and it works", async () => {
		const s = setup();
		const msg = await post(s.general, s.guild.owner, "ip!autodelete");
		const add = idOf(msg, "Add a rule");
		// a shape this version can't read, at a later stage than the buttons on screen
		await t.bot.query(
			"update elements set state = ?, stage = 3 where id = ?",
			['{"rulez": 5}', rowOf(add)],
		);
		const r = await click(msg, s.guild.owner, add);
		expect(r.type).toBe(7);
		expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
			"## 🗑️ Autodelete
			-# No rules yet."
		`);
		expect(
			await t.bot.query(
				"select source from error_reports where guild_id = ?",
				[s.guild.id],
			),
		).toEqual([]);
		// its buttons act: Add a rule opens the rule's page
		const again = await click(msg, s.guild.owner, idOf(msg, "Add a rule"));
		expect(again.type).toBe(7);
		expect(textOf(again.data)).not.toContain("No rules yet.");
	});

	it("two presses at once", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwtest counter");
		const add = idOf(msg, "+1");
		const [a, b] = await Promise.all([
			t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, s.alice, add),
			),
			t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, s.bob, add),
			),
		]);
		// one acts, the other redraws what it stored
		expect([shown(a), shown(b)]).toEqual([
			"7 **Count**: 1",
			"7 **Count**: 1",
		]);
	});

	it("a select from an older render", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwnew flip");
		const roles = componentsOf(msg).find((c) => c.type === 6)!.custom_id!;
		// alice's second choice is from this render, after the first changed the message
		const firstView = t.discord.olderRender(msg);
		const choose = async (values: string[]) =>
			await t.discord.waitForInteractionResponse(
				t.discord.chooseInSelect(firstView, s.alice, roles, values, {
					roles: Object.fromEntries(
						values.map((v) => [v, { id: v, name: v }]),
					),
				}),
			);
		expect(shown(await choose(["40"]))).toBe(
			"7 Legacy card: roles 40, note none",
		);
		// the choice is dropped: the select shows the stored roles again
		expect(shown(await choose(["41"]))).toBe(
			"7 Legacy card: roles 40, note none",
		);
	});

	it("a modal opened from an older render", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwtest counter");
		const opened = await click(msg, s.alice, idOf(msg, "Rename"));
		expect(opened.type).toBe(9);
		await click(msg, s.bob, idOf(msg, "+1"));
		const submit = (message?: FakeMessage) =>
			t.discord.waitForInteractionResponse(
				t.discord.submitModal(
					s.general,
					s.alice,
					opened.data.custom_id,
					"Total",
					message,
				),
			);
		// not opened from a message: nothing to update
		expect(shown(await submit())).toBe(
			"4 <:error:0> This message is out of date, and inter·punct couldn't update it. Use the command again to get a new one.",
		);
		// the typed name is dropped: the message shows the stored state again
		expect(shown(await submit(msg))).toBe("7 **Count**: 1");
		expect(t.discord.redact(msg.content)).toBe("**Count**: 1");
	});

	it("a game after a restart, from an older render", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!tictactoe");
		const join = idOf(msg, "Join");
		const lobby = t.discord.olderRender(msg);
		expect((await click(msg, s.bob, join)).type).toBe(7);
		await t.bot.restart();
		const r = await click(lobby, s.bob, join);
		expect(shown(r).split("\n").slice(0, 2)).toEqual([
			"7 ### Tic Tac Toe",
			"It's <@<user:alice>>'s turn (X).",
		]);
		// the redrawn buttons act after the restart
		const tile = componentsOf(msg).find((c) => c.type === 2)!;
		expect((await click(msg, s.alice, tile.custom_id!)).type).toBe(7);
	});

	it("an old GAME|… id from an older render", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!tictactoe");
		const join = idOf(msg, "Join");
		const row = rowOf(join);
		expect((await click(msg, s.bob, join)).type).toBe(7);
		const legacy = `#0#GAME|${row.toString(36).padStart(7, "0")}|TTT|0|join`;
		// a stage that isn't a number redraws too
		const odd = `#1#GAME|${row.toString(36).padStart(7, "0")}|TTT|x`;
		// the game's buttons in the ids an older version made
		const old = t.discord.olderRender(
			t.discord.botMessageWith(s.general, [legacy, odd]),
		);
		expect(
			shown(await click(old, s.bob, legacy))
				.split("\n")
				.slice(0, 2),
		).toEqual(["7 ### Tic Tac Toe", "It's <@<user:alice>>'s turn (X)."]);
		expect((await click(old, s.bob, odd)).type).toBe(7);
	});
});

describe("a press that can't act, with two bot processes", () => {
	const t = useBot({
		shards: 2,
		botProcesses: 2,
		extraFeatures: ["test"],
	});

	it("redraws in the process that has the guild, either one", async () => {
		for (const shard of [0, 1]) {
			let id: string;
			do id = snowflake();
			while (shardOf(id, 2) !== shard);
			const guild = t.discord.createGuild({ id });
			const general = guild.addChannel("general");
			const alice = t.discord.createUser("alice");
			const bob = t.discord.createUser("bob");
			guild.addMember(alice);
			guild.addMember(bob);
			t.discord.deliverGuild(guild);

			const mark = t.discord.mark();
			t.discord.userSends(general, alice, "ip!fwtest counter");
			await t.discord.waitForBotMessage(general, { after: mark });
			const msg = t.discord.botMessagesIn(general).at(-1)!;
			const add = idOf(msg, "+1");
			const firstRender = t.discord.olderRender(msg);
			const [a, b] = await Promise.all(
				[alice, bob].map((u) =>
					t.discord.waitForInteractionResponse(
						t.discord.clickButton(msg, u, add),
					),
				),
			);
			expect([a, b].map((r) => `${r.type} ${r.data.content}`)).toEqual([
				"7 **Count**: 1",
				"7 **Count**: 1",
			]);
			// an older render, then the redrawn button acts
			const stale = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(firstRender, bob, add),
			);
			expect(`${stale.type} ${stale.data.content}`).toBe(
				"7 **Count**: 1",
			);
			const next = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, bob, idOf(msg, "+1")),
			);
			expect(`${next.type} ${next.data.content}`).toBe("7 **Count**: 2");
		}
	});
});
