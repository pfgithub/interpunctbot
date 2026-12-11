// A press on a persistent element that can't act (src/bot/framework/elements.ts): a
// button, select or modal from an older render, a custom_id whose message the element
// can't decode, a row that is gone, two presses at once, a game after a restart, and the
// games' old GAME|… ids.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../harness/fake-discord";

type Component = {
	type: number;
	custom_id?: string;
	label?: string;
	components?: Component[];
};
const all = (list: Component[]): Component[] =>
	list.flatMap((c) => [c, ...all(c.components ?? [])]);
const componentsOf = (m: { components?: unknown[] }) =>
	all((m.components ?? []) as Component[]);
const idOf = (m: { components?: unknown[] }, label: string) =>
	componentsOf(m).find((c) => c.label === label)!.custom_id!;
/** an element custom_id's row id */
const rowOf = (id: string) =>
	parseInt(id.replace(/^#.+?#/, "").split("|")[2], 36);

describe("a press on an element that can't act", () => {
	const t = useBot({ env: { INTERPUNCT_TEST_FEATURE: "1" } });

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.makeUser("alice");
		const bob = t.discord.makeUser("bob");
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
		`${r.type} ${t.discord.redact(r.data.content ?? "")}`;

	it("a button from an older render", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwtest counter");
		const add = idOf(msg, "+1");
		expect(shown(await click(msg, s.alice, add))).toBe("7 **Count**: 1");
		expect(shown(await click(msg, s.bob, add))).toBe(
			"4 <:error:<id>> This button is no longer active.",
		);
		const [row] = await t.bot.query<{ stage: number }>(
			"select stage from elements where id = ?",
			[rowOf(add)],
		);
		expect(Number(row.stage)).toBe(1);
	});

	it("a custom_id whose message the element doesn't know", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwtest counter");
		const unknown = idOf(msg, "+1").replace(/\|a$/, "|zz");
		expect(shown(await click(msg, s.alice, unknown))).toBe(
			"4 <:error:<id>> This button is no longer active.",
		);
	});

	it("a row that is gone, and a kind that isn't registered", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwtest counter");
		const add = idOf(msg, "+1");
		await t.bot.query("delete from elements where id = ?", [rowOf(add)]);
		expect(shown(await click(msg, s.alice, add))).toBe(
			"4 <:error:<id>> This game no longer exists.",
		);
		const nokind = add.replace("|FWCOUNT|", "|NOSUCHKIND|");
		expect(shown(await click(msg, s.alice, nokind))).toBe(
			"4 <:error:<id>> This button is no longer active.",
		);
	});

	it("a stored state the element can't render", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwtest counter");
		const add = idOf(msg, "+1");
		await t.bot.query(
			"update elements set state = ?, stage = 3 where id = ?",
			["null", rowOf(add)],
		);
		expect(shown(await click(msg, s.alice, add))).toBe(
			"4 <:error:<id>> This button is no longer active.",
		);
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
		expect([shown(a), shown(b)].sort()).toEqual([
			"4 <:error:<id>> This button is no longer active.",
			"7 **Count**: 1",
		]);
	});

	it("a select from an older render", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!fwnew flip");
		const roles = componentsOf(msg).find((c) => c.type === 6)!.custom_id!;
		const choose = async (values: string[]) =>
			await t.discord.waitForInteractionResponse(
				t.discord.chooseInSelect(msg, s.alice, roles, values, {
					roles: Object.fromEntries(
						values.map((v) => [v, { id: v, name: v }]),
					),
				}),
			);
		expect(shown(await choose(["40"]))).toBe(
			"7 Legacy card: roles 40, note none",
		);
		expect(shown(await choose(["41"]))).toBe(
			"4 <:error:<id>> This button is no longer active.",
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
		expect(shown(await submit(msg))).toBe(
			"4 <:error:<id>> This button is no longer active.",
		);
		// not opened from a message: nothing to update
		expect(shown(await submit())).toBe(
			"4 <:error:<id>> This button is no longer active.",
		);
		expect(t.discord.redact(msg.content)).toBe("**Count**: 1");
	});

	it("a game after a restart, from an older render", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!tictactoe");
		const join = idOf(msg, "Join Game");
		expect((await click(msg, s.bob, join)).type).toBe(7);
		await t.bot.restart();
		expect(shown(await click(msg, s.bob, join))).toBe(
			"4 <:error:<id>> This button is no longer active.",
		);
	});

	it("an old GAME|… id from an older render", async () => {
		const s = setup();
		const msg = await post(s.general, s.alice, "ip!tictactoe");
		const join = idOf(msg, "Join Game");
		const row = rowOf(join);
		expect((await click(msg, s.bob, join)).type).toBe(7);
		const legacy = `#0#GAME|${row.toString(36).padStart(7, "0")}|TTT|0|join`;
		expect(shown(await click(msg, s.bob, legacy))).toBe(
			"4 <:error:<id>> This button is no longer active.",
		);
	});
});
