// The framework's newer Discord features end to end, through the test-only feature
// tests/fixtures/features/fwtest/discord.ts (given with `extraFeatures`): components v2
// layouts on every surface, a legacy message becoming a layout (an update, a deferred
// update, a plain edit) and never the reverse, embeds, select menus, a collapsible and an
// overflow menu, and a modal of labelled inputs with a color picker. The fake Discord enforces Discord's rules for v2 messages, so these
// tests fail if the framework sends what Discord would refuse.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { idOf } from "../harness/layout";
import { Perm, type FakeMessage } from "../../sim/fake-discord";
import { allComponents, type Component } from "../../sim/flow/view";

const V2 = 1 << 15;
const INTERNAL_ERROR = "<:error:0> Something went wrong on inter·punct's side";

const texts = (m: { components: unknown[] }) =>
	allComponents(m.components as Component[])
		.filter((c) => c.type === 10)
		.map((c) => c.content);

describe("framework: newer Discord features", () => {
	const t = useBot({ extraFeatures: ["test"] });

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		t.discord.deliverGuild(guild);
		return { guild, general, owner: guild.owner };
	}

	/** Runs a text command and returns the bot's stored reply. */
	async function text(
		s: ReturnType<typeof setup>,
		content: string,
		match?: RegExp,
	) {
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.owner, content);
		await t.discord.waitForBotMessage(s.general, { after: start, match });
		return t.discord.botMessagesIn(s.general).at(-1)!;
	}

	async function click(
		msg: FakeMessage,
		s: ReturnType<typeof setup>,
		label: string,
	) {
		const ix = t.discord.clickButton(msg, s.owner, idOf(msg, label));
		return await t.discord.waitForInteractionResponse(ix);
	}

	it("a layout reply on a text command: v2 flag, no content, the author's mention in the first text", async () => {
		const s = setup();
		const msg = await text(s, "ip!fwnew card");
		expect(msg.flags & V2).toBe(V2);
		expect(msg.content).toBe("");
		expect(texts(msg)).toEqual([
			`<@${s.owner.id}>, <:success:0> A card for <@1>`,
			"**bold**",
		]);
	});

	it("a layout reply on a slash command, and after a defer (the flag set when it's filled)", async () => {
		const s = setup();
		const ix = t.discord.slashCommand(s.general, s.owner, "fwnew", [
			{ type: 1, name: "card", options: [] },
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(r.type).toBe(4);
		expect(r.data.flags).toBe(V2);
		expect("content" in r.data).toBe(false);

		const slow = t.discord.slashCommand(s.general, s.owner, "fwnew", [
			{ type: 1, name: "slowcard", options: [] },
		]);
		expect((await t.discord.waitForInteractionResponse(slow)).type).toBe(5);
		const filled = await t.discord.waitForInteractionResponse(slow, {
			nth: 1,
		});
		expect(filled.kind).toBe("edit_original");
		expect(filled.data.flags).toBe(V2);
		expect(texts(filled.data)[0]).toBe("A card for <@1>");
	});

	it("an element's legacy message becomes a layout on the next press, and can't go back", async () => {
		t.bot.allowErrorLogs();
		const s = setup();
		const msg = await text(s, "ip!fwnew flip");
		expect(msg.flags & V2).toBe(0);
		expect(msg.embeds).toEqual([
			{ title: "Card", description: "roles none, note none" },
		]);

		const up = await click(msg, s, "Upgrade");
		expect(up.type).toBe(7);
		expect(up.data).toMatchObject({ content: null, embeds: [], flags: V2 });
		expect(msg.flags & V2).toBe(V2);
		expect(msg.content).toBe("");
		expect(msg.embeds).toEqual([]);
		expect(texts(msg)).toEqual([
			"Layout card: roles none, note none",
			"Go back to a legacy message",
		]);

		// a v2 message can't become a legacy one: refused before anything is sent
		const callsBefore = t.discord.calls.length;
		const back = await click(msg, s, "Back");
		expect(back.data.content).toContain(INTERNAL_ERROR);
		expect(msg.flags & V2).toBe(V2);
		expect(
			t.discord.calls
				.slice(callsBefore)
				.filter((c) => c.route.startsWith("PATCH")),
		).toEqual([]);
	});

	it("the upgrade works through a deferred update too", async () => {
		const s = setup();
		const msg = await text(s, "ip!fwnew flip");
		const ix = t.discord.clickButton(
			msg,
			s.owner,
			idOf(msg, "Slow upgrade"),
		);
		expect((await t.discord.waitForInteractionResponse(ix)).type).toBe(6);
		const edit = await t.discord.waitForInteractionResponse(ix, {
			nth: 1,
			timeout: 15_000,
		});
		expect(edit.kind).toBe("edit_original");
		expect(edit.data).toMatchObject({
			content: null,
			embeds: [],
			flags: V2,
		});
		expect(msg.flags & V2).toBe(V2);
		expect(texts(msg)[0]).toBe("Layout card: roles none, note none");
	});

	it("and through an edit outside an interaction; a layout edited into a legacy message is refused", async () => {
		t.bot.allowErrorLogs();
		const s = setup();
		const start = t.discord.mark();
		const reply = await text(s, "ip!fwnew relay", /Relayed/);
		expect(reply.content).toBe(`<@${s.owner.id}>, Relayed.`);
		const edited = t.discord
			.botMessagesIn(s.general)
			.find((m) => m.flags & V2 && texts(m)[0] === "A card for <@1>")!;
		expect(edited.content).toBe("");
		expect(edited.embeds).toEqual([]);
		const editCall = t.discord.calls
			.slice(start)
			.find(
				(c) => c.route === "PATCH /channels/:channel/messages/:message",
			)!;
		expect(editCall.body).toMatchObject({
			content: null,
			embeds: [],
			flags: V2,
		});

		const before = t.discord.mark();
		// the card has no content; the next message is the error reply (Discord's refusal
		// reads as a Discord error: the permissions wording)
		const failed = await text(s, "ip!fwnew unrelay", /./);
		expect(failed.content).toContain("<:error:");
		expect(failed.content).not.toContain("Unrelayed");
		const refused = t.discord.calls
			.slice(before)
			.find(
				(c) => c.route === "PATCH /channels/:channel/messages/:message",
			)!;
		expect(refused.status).toBe(400);
	});

	it("the fake Discord refuses setting the flag without clearing the content", async () => {
		const s = setup();
		const msg = await text(s, "ip!fwnew flip");
		const res = await fetch(
			`${t.discord.apiUrl}/v10/channels/${s.general.id}/messages/${msg.id}`,
			{
				method: "PATCH",
				headers: {
					"content-type": "application/json",
					// the bot's token, as its own requests send it
					authorization: t.discord.calls.find((c) => c.authorization)!
						.authorization!,
				},
				body: JSON.stringify({
					flags: V2,
					components: [{ type: 10, content: "x" }],
				}),
			},
		);
		expect(res.status).toBe(400);
		expect(msg.flags & V2).toBe(0);
	});

	it("a select menu's choice reaches the element, and renders as the new defaults", async () => {
		const s = setup();
		const msg = await text(s, "ip!fwnew flip");
		const roles = allComponents(msg.components as Component[]).find(
			(c) => c.type === 6,
		)!;
		const ix = t.discord.chooseInSelect(
			msg,
			s.owner,
			roles.custom_id!,
			["40", "41"],
			{
				roles: {
					40: { id: "40", name: "a" },
					41: { id: "41", name: "b" },
				},
			},
		);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(r.type).toBe(7);
		expect(msg.content).toBe("Legacy card: roles 40 41, note none");
		expect(
			allComponents(msg.components as Component[]).find(
				(c) => c.type === 6,
			)!.default_values,
		).toEqual([
			{ id: "40", type: "role" },
			{ id: "41", type: "role" },
		]);
	});

	it("a modal of labelled inputs: opened from a layout, its fields typed in the update", async () => {
		const s = setup();
		const msg = await text(s, "ip!fwnew flip");
		await click(msg, s, "Upgrade");
		const opened = await click(msg, s, "Form");
		expect(opened.type).toBe(9);
		expect(opened.data.components).toEqual([
			{
				type: 18,
				label: "Note",
				component: { type: 4, custom_id: "note", style: 1, value: "" },
			},
			{
				type: 18,
				label: "Agree",
				component: { type: 23, custom_id: "agree" },
			},
			{
				type: 18,
				label: "Color",
				component: { type: 28, custom_id: "color", required: false },
			},
		]);
		const ix = t.discord.submitLabelledModal(
			s.general,
			s.owner,
			opened.data.custom_id,
			{
				note: { type: 4, value: "hello" },
				agree: { type: 23, value: true },
				color: { type: 28, value: 0x57f287 },
			},
			{ message: msg },
		);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(r.type).toBe(7);
		expect("content" in r.data).toBe(false); // already a layout: nothing to clear
		expect(texts(msg)[0]).toBe(
			"Layout card: roles none, note hello, agreed, color #57f287",
		);
	});

	it("a collapsible's button and an overflow menu's item reach the element", async () => {
		const s = setup();
		const msg = await text(s, "ip!fwnew flip");
		await click(msg, s, "Upgrade");
		const top = msg.components as Component[];
		const fold = top.find((c) => c.type === 24)!;
		expect(fold.items?.map((i) => i.label)).toEqual(["More"]);
		const menu = allComponents(top).find((c) => c.type === 25)!;
		expect(menu.groups).toEqual([
			{
				components: [
					{
						type: 26,
						label: "Note from the menu",
						custom_id: expect.stringMatching(/^#\w+#/) as string,
					},
					{
						type: 26,
						style: 3,
						label: "Docs",
						url: "https://interpunct.info",
					},
				],
			},
		]);

		const ix = t.discord.clickButton(
			msg,
			s.owner,
			idOf(msg, "Note from the menu"),
		);
		expect(ix.data).toMatchObject({ component_type: 26 });
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(r.type).toBe(7);
		expect(texts(msg)[0]).toBe("Layout card: roles none, note menu");
		// the Form button inside the collapsible works as any other
		const opened = await click(msg, s, "Form");
		expect(opened.type).toBe(9);
	});

	// what a command does in its channel itself needs the bot there; its answer doesn't
	// (src/bot/framework/channel-access.ts)
	describe("a channel the bot can't use", () => {
		function hiddenChannel(s: ReturnType<typeof setup>, deny: bigint) {
			return s.guild.addChannel("hidden", {
				overwrites: [
					{ id: s.guild.botRole.id, type: 0, allow: 0n, deny },
				],
			});
		}
		const relay = (
			channel: ReturnType<typeof hiddenChannel>,
			s: ReturnType<typeof setup>,
		) =>
			t.discord.waitForInteractionResponse(
				t.discord.slashCommand(channel, s.owner, "fwnew", [
					{ type: 1, name: "relay", options: [] },
				]),
			);

		it("a command that answers only: answered where the bot can't see", async () => {
			const s = setup();
			const hidden = hiddenChannel(s, Perm.ViewChannel);
			const r = await t.discord.waitForInteractionResponse(
				t.discord.slashCommand(hidden, s.owner, "fwnew", [
					{ type: 1, name: "card", options: [] },
				]),
			);
			expect(r.type).toBe(4);
			expect(r.data.flags).toBe(V2);
		});

		it("a command that posts in the channel: says the bot can't see it, and posts nothing", async () => {
			const s = setup();
			const hidden = hiddenChannel(s, Perm.ViewChannel);
			const r = await relay(hidden, s);
			expect(r.data.content).toBe(
				"<:error:0> This needs inter·punct to send messages in this channel, and it can't. Give inter·punct's role the **View Channel** and **Send Messages** permissions in this channel's permissions, then try again.",
			);
			expect(r.data.flags & (1 << 6)).toBe(1 << 6);
			expect(t.discord.botMessagesIn(hidden)).toEqual([]);
		});

		it("a command that posts in the channel: says the bot can't send there", async () => {
			const s = setup();
			const muted = hiddenChannel(s, Perm.SendMessages);
			const r = await relay(muted, s);
			expect(r.data.content).toBe(
				"<:error:0> This needs inter·punct to send messages in this channel, and it can't. Give inter·punct's role the **View Channel** and **Send Messages** permissions in this channel's permissions, then try again.",
			);
		});
	});
});
