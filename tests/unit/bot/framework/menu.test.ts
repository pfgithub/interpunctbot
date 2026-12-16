// The message context menu (menu.ts): the "interpunct" command answers with the actions
// that apply to the message, as MSGACT buttons; a button runs its action on the message
// fetched again.

import { describe, expect, it } from "vitest";
import type { FetchedMessage } from "../../../../src/bot/framework/context";
import type { Feature } from "../../../../src/bot/framework/feature";
import { FeatureRegistry } from "../../../../src/bot/framework/feature";
import { messageAction } from "../../../../src/bot/framework/menu";
import { fail, reply } from "../../../../src/bot/framework/response";
import { route } from "../../../../src/bot/framework/routes";
import { fwHarness } from "../../helpers/framework-harness";
import { base, press } from "../../helpers/interactions";
import { asChannelId, asMessageId, asUserId } from "../../helpers/ids";

const mine: FetchedMessage = {
	id: asMessageId("41"),
	channelId: asChannelId("20"),
	authorId: asUserId("100"),
	content: "from the bot",
};
const theirs: FetchedMessage = {
	...mine,
	id: asMessageId("42"),
	authorId: asUserId("30"),
};

const feature: Feature = {
	name: "menu",
	messageActions: [
		messageAction({
			id: "edit",
			label: "Edit",
			offer: (_ctx, m) => m.authorId === "100",
			run: (_ctx, m) =>
				m.authorId === "100"
					? reply("editing " + m.content, { visibility: "private" })
					: fail("not mine"),
		}),
		messageAction({
			id: "source",
			label: "View source",
			offer: () => true,
			run: (_ctx, m) => reply(m.content, { visibility: "private" }),
		}),
	],
};

const menu = (target: string) => ({
	...base,
	type: 2,
	data: { type: 3, name: "interpunct", target_id: target, resolved: {} },
});
type Data = {
	content: string;
	flags?: number;
	components?: { components: { label: string; custom_id: string }[] }[];
};
const data = (s: unknown) => (s as { respond: { data: Data } }).respond.data;

describe("the message context menu", () => {
	it("offers the actions that apply, as buttons, privately", async () => {
		const { sent, handle, usage } = await fwHarness(
			[feature],
			[mine, theirs],
		);
		await handle(menu("41"));
		await handle(menu("42"));
		expect(sent.map(data)).toEqual([
			{
				content:
					"What do you want to do with https://discord.com/channels/10/20/41?",
				allowed_mentions: { parse: [], users: [], roles: [] },
				components: [
					{
						type: 1,
						components: [
							{
								type: 2,
								style: 2,
								label: "Edit",
								custom_id: "#0#MSGACT|edit|20|41",
							},
							{
								type: 2,
								style: 2,
								label: "View source",
								custom_id: "#1#MSGACT|source|20|41",
							},
						],
					},
				],
				flags: 64,
			},
			expect.objectContaining({
				components: [
					{
						type: 1,
						components: [
							expect.objectContaining({ label: "View source" }),
						],
					},
				],
			}),
		]);
		expect(usage).toEqual([
			"context_menu|interpunct|ok",
			"context_menu|interpunct|ok",
		]);
	});

	it("nothing applies, or the message is gone", async () => {
		const quiet: Feature = {
			name: "q",
			messageActions: [
				messageAction({
					id: "never",
					label: "Never",
					offer: () => false,
					run: () => fail("no"),
				}),
			],
		};
		const { sent, handle } = await fwHarness([quiet], [mine]);
		await handle(menu("41"));
		await handle(menu("43"));
		expect(sent.map(data).map((d) => [d.content, d.flags])).toEqual([
			["There's nothing I can do with this message.", 64],
			["<:error:0> I can't find that message.", 64],
		]);
	});

	it("a button runs its action on the message, fetched again", async () => {
		const { sent, handle, usage } = await fwHarness(
			[feature],
			[mine, theirs],
		);
		await handle(press("#0#MSGACT|edit|20|41"));
		await handle(press("#0#MSGACT|edit|20|42"));
		await handle(press("MSGACT|source|20|42"));
		await handle(press("MSGACT|gone|20|42"));
		await handle(press("MSGACT|source|20|43"));
		await handle(press("MSGACT|source"));
		expect(sent.map(data).map((d) => d.content)).toEqual([
			"editing from the bot",
			"<:error:0> not mine",
			"from the bot",
			"<:error:0> That action is no longer available.",
			"<:error:0> I can't find that message any more.",
			"<:error:0> I can't find that message any more.",
		]);
		expect(new Set(usage)).toEqual(new Set(["component|MSGACT|ok"]));
	});

	it("more actions than five rows hold: the first five rows' worth are offered", async () => {
		const many: Feature = {
			name: "many",
			messageActions: Array.from({ length: 26 }, (_, i) =>
				messageAction({
					id: "a" + String.fromCharCode(97 + i),
					label: "Action " + i,
					offer: () => true,
					run: () => fail("no"),
				}),
			),
		};
		const { sent, handle } = await fwHarness([many], [mine]);
		await handle(menu("41"));
		const rows = data(sent[0]).components!;
		expect(rows).toHaveLength(5);
		expect(rows.flatMap((r) => r.components).at(-1)?.label).toBe(
			"Action 24",
		);
	});

	it("registers the menu only when a feature offers actions", async () => {
		expect([...(await fwHarness([feature])).fw.messageCommands()]).toEqual([
			[
				"interpunct",
				{ type: 3, description: "", default_member_permissions: null },
			],
		]);
		expect([...(await fwHarness([])).fw.messageCommands()]).toEqual([]);
	});

	it("refuses duplicate actions, bad ids and a route named MSGACT", () => {
		expect(() => new FeatureRegistry([feature, feature])).toThrow(
			'two message actions named "edit"',
		);
		expect(() =>
			messageAction({
				id: "Edit",
				label: "",
				offer: () => true,
				run: () => fail(""),
			}),
		).toThrow("lowercase letters");
		expect(
			() =>
				new FeatureRegistry([
					{
						name: "r",
						routes: [
							route({
								prefix: "MSGACT",
								parse: () => ({}),
								handle: () => fail(""),
							}),
						],
					},
				]),
		).toThrow("the route prefix MSGACT is taken");
	});
});
