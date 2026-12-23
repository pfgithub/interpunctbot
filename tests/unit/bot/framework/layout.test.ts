// Components v2 layouts: their JSON and limits, replies with them on every surface, and
// the format rule for updates: a legacy message may become a layout, never the reverse.

import * as d from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { command } from "../../../../src/bot/framework/command";
import { element } from "../../../../src/bot/framework/elements";
import {
	container,
	file,
	fitsLimits,
	gallery,
	layout,
	prefixLayout,
	row,
	section,
	separator,
	textBlock,
	thumbnail,
	wireLayout,
	type Layout,
} from "../../../../src/bot/framework/layout";
import {
	button,
	select,
	type LegacyMessage,
} from "../../../../src/bot/framework/message";
import {
	markdownOf,
	markup,
	mention,
	raw,
} from "../../../../src/bot/framework/markup";
import { reply } from "../../../../src/bot/framework/response";
import { wireView } from "../../../../src/bot/framework/view";
import { fwHarness } from "../../helpers/framework-harness";
import { press, slash } from "../../helpers/interactions";

const V2 = d.MessageFlags.IsComponentsV2;

describe("layouts", () => {
	it("become Discord's JSON with IS_COMPONENTS_V2, buttons positioned over the whole layout", () => {
		const l = layout(
			[
				textBlock("# not a heading"),
				section(
					[markup`**${"a*b"}**`, raw("_two_")],
					button({ label: "Go", customId: "GO" }),
				),
				container({ accent: 0xff0000, spoiler: true }, [
					section(
						"pic",
						thumbnail("https://i/t.png", { description: "alt" }),
					),
					gallery([
						"https://i/1.png",
						{ url: "attachment://b.png", spoiler: true },
					]),
					separator({ divider: false, spacing: "large" }),
					file("b.png"),
					row(
						button({ label: "1", customId: "N" }),
						button({ label: "2", customId: "N" }),
					),
				]),
				row(
					select({
						customId: "S",
						options: [{ label: "a", value: "a" }],
					}),
				),
			],
			{ files: [{ name: "b.png", data: new Uint8Array([1]) }] },
		);
		expect(wireLayout(l)).toEqual({
			components: [
				{ type: 10, content: "\\# not a heading" },
				{
					type: 9,
					components: [
						{ type: 10, content: "**a\\*b**" },
						{ type: 10, content: "_two_" },
					],
					accessory: {
						type: 2,
						style: d.ButtonStyle.Secondary,
						custom_id: "#0#GO",
						label: "Go",
					},
				},
				{
					type: 17,
					accent_color: 0xff0000,
					spoiler: true,
					components: [
						{
							type: 9,
							components: [{ type: 10, content: "pic" }],
							accessory: {
								type: 11,
								media: { url: "https://i/t.png" },
								description: "alt",
							},
						},
						{
							type: 12,
							items: [
								{ media: { url: "https://i/1.png" } },
								{
									media: { url: "attachment://b.png" },
									spoiler: true,
								},
							],
						},
						{ type: 14, divider: false, spacing: 2 },
						{ type: 13, file: { url: "attachment://b.png" } },
						{
							type: 1,
							components: [
								expect.objectContaining({ custom_id: "#1#N" }),
								expect.objectContaining({ custom_id: "#2#N" }),
							],
						},
					],
				},
				{
					type: 1,
					components: [
						expect.objectContaining({ type: 3, custom_id: "#3#S" }),
					],
				},
			],
			allowed_mentions: { parse: [], users: [], roles: [] },
			flags: V2,
			attachments: [{ id: 0, filename: "b.png" }],
		});
	});

	it("collect the pings of every text into allowed_mentions", () => {
		const l = layout([
			textBlock(markup`${mention({ user: "1", ping: true })}`),
			container({}, [
				section(
					markup`${mention({ role: "2", ping: true })} ${mention({ user: "3", ping: false })}`,
					thumbnail("https://i/t.png"),
				),
			]),
		]);
		expect(wireLayout(l).allowed_mentions).toEqual({
			parse: [],
			users: ["1"],
			roles: ["2"],
		});
	});

	it("put a text command's mention before the first text, or above it when it starts a heading", () => {
		const texts = (l: Layout) =>
			l.layout.map((b) =>
				b.type === "text" ? markdownOf(b.text) : b.type,
			);
		const prefix = raw("");
		expect(
			texts(prefixLayout(layout([textBlock("Saved.")]), prefix)),
		).toEqual(["Saved."]);
		expect(
			texts(
				prefixLayout(
					layout([textBlock(raw("## Settings\nx"))]),
					prefix,
				),
			),
		).toEqual(["", "## Settings\nx"]);
	});

	it("clear a legacy message's content and embeds when they upgrade it", () => {
		const l = layout([textBlock("x")]);
		expect("content" in wireLayout(l)).toBe(false);
		expect(wireLayout(l, { edit: true })).toMatchObject({
			content: null,
			embeds: [],
		});
		expect(wireLayout({ ...l, silent: true }).flags).toBe(V2 | 4096);
	});

	it("refuse what Discord would refuse", () => {
		const many = Array.from({ length: 41 }, () => textBlock("x"));
		expect(() => wireLayout(layout(many))).toThrow(
			"more than 40 components in a layout",
		);
		expect(() =>
			wireLayout(
				layout([
					textBlock("x".repeat(3000)),
					textBlock("y".repeat(1001)),
				]),
			),
		).toThrow("layout text longer than 4000 characters");
		expect(() =>
			wireLayout(layout([section([], thumbnail("https://i"))])),
		).toThrow("a section has 1 to 3 texts");
		expect(() => wireLayout(layout([gallery([])]))).toThrow(
			"a gallery has 1 to 10 items",
		);
	});
});

type FlipState = { layout: boolean; n: number };
const flip = element<FlipState, "next" | "legacy">({
	kind: "FLIP",
	encode: (m) => [m],
	decode: ([m]) => (m === "next" || m === "legacy" ? m : undefined),
	render: (
		s,
	): LegacyMessage<"next" | "legacy"> | Layout<"next" | "legacy"> =>
		s.layout
			? layout([
					textBlock(`layout ${s.n}`),
					row(
						button({ label: "Next", on: "next" }),
						button({ label: "Legacy", on: "legacy" }),
					),
				])
			: {
					text: raw(`legacy ${s.n}`),
					embeds: [],
					rows: [[button({ label: "Next", on: "next" })]],
				},
	update: (s, m) => ({
		state:
			m === "next"
				? { layout: true, n: s.n + 1 }
				: { layout: false, n: s.n },
	}),
});
const docs = { usage: "x", description: "X", examples: [] };
const feature = {
	name: "l",
	commands: [
		command({
			name: "flip",
			docs,
			args: {},
			run: (ctx) => flip.create(ctx, { layout: false, n: 0 }),
		}),
		command({
			name: "shown",
			docs,
			args: {},
			run: () =>
				reply(
					layout([
						textBlock(
							markup`shown ${mention({ user: "9", ping: true })}`,
						),
					]),
					{
						visibility: "private",
						tone: "success",
					},
				),
		}),
		command({
			name: "card",
			docs,
			args: {},
			run: () =>
				reply(layout([section("card", thumbnail("https://i/t.png"))])),
		}),
	],
	elements: [flip],
};

type Respond = {
	respond: { type: number; data: Record<string, unknown> };
};

describe("fitsLimits", () => {
	it("checks an element's layout, whose buttons carry messages, against Discord's limits", () => {
		const panel = (text: string) =>
			layout<{ t: "press" }>([
				textBlock(raw(text)),
				row(button({ label: "Press", on: { t: "press" } })),
			]);
		expect(fitsLimits(panel("a".repeat(4000)))).toBe(true);
		expect(fitsLimits(panel("a".repeat(4001)))).toBe(false);
	});
});

describe("updates keep Discord's format rule", () => {
	it("a legacy message becomes a layout: the update clears its content and embeds", async () => {
		const { sent, handle } = await fwHarness([feature]);
		await handle(slash("flip"));
		const created = (sent[0] as Respond).respond.data;
		expect(created.content).toBe("legacy 0");
		expect(created.flags).toBeUndefined();
		const id = (
			created.components as { components: { custom_id: string }[] }[]
		)[0]!.components[0]!.custom_id;
		await handle(press(id, { flags: 0 }));
		const update = (sent[1] as Respond).respond;
		expect(update.type).toBe(d.InteractionResponseType.UpdateMessage);
		expect(update.data).toMatchObject({
			content: null,
			embeds: [],
			flags: V2,
			components: [{ type: 10, content: "layout 1" }, { type: 1 }],
		});
	});

	it("a layout stays one: no clearing when the message is already components v2", async () => {
		const { sent, handle } = await fwHarness([feature]);
		await handle(slash("flip"));
		const first = (sent[0] as Respond).respond.data;
		const id = (
			first.components as { components: { custom_id: string }[] }[]
		)[0]!.components[0]!.custom_id;
		await handle(press(id, { flags: 0 }));
		const layoutIds = (
			(sent[1] as Respond).respond.data.components as {
				components?: { custom_id: string }[];
			}[]
		)[1]!.components!.map((c) => c.custom_id);
		await handle(press(layoutIds[0]!, { flags: V2 }));
		const again = (sent[2] as Respond).respond.data;
		expect("content" in again).toBe(false);
		expect(again.flags).toBe(V2);
	});

	it("a layout never becomes a legacy message: an error before anything is sent", async () => {
		const { sent, handle, reports } = await fwHarness([feature]);
		await handle(slash("flip"));
		const first = (sent[0] as Respond).respond.data;
		const id = (
			first.components as { components: { custom_id: string }[] }[]
		)[0]!.components[0]!.custom_id;
		await handle(press(id, { flags: 0 }));
		const layoutIds = (
			(sent[1] as Respond).respond.data.components as {
				components?: { custom_id: string }[];
			}[]
		)[1]!.components!.map((c) => c.custom_id);
		await handle(press(layoutIds[1]!, { flags: V2 }));
		expect(reports).toHaveLength(1);
		expect(String(reports[0]![2])).toContain(
			"a components v2 message can't become a legacy message",
		);
		// only the internal-error reply went out, no update
		expect(sent.slice(2)).toEqual([
			{
				respond: expect.objectContaining({
					type: d.InteractionResponseType.ChannelMessageWithSource,
				}),
			},
		]);
	});
});

describe("layout replies", () => {
	it("a tone's marker goes into the first text block; ephemeral and v2 flags combine", async () => {
		const { sent, handle } = await fwHarness([feature]);
		await handle(slash("shown"));
		expect((sent[0] as Respond).respond.data).toEqual({
			components: [
				{
					type: 10,
					content: "<:success:0> shown <@9>",
				},
			],
			allowed_mentions: { parse: [], users: ["9"], roles: [] },
			flags: V2 | d.MessageFlags.Ephemeral,
		});
	});

	it("on a text command: a reply to the command, the marker in the first text block", async () => {
		const { sent, text } = await fwHarness([feature]);
		await text("card");
		expect(sent).toEqual([
			{
				send: "20",
				body: expect.objectContaining({
					components: [expect.objectContaining({ type: 9 })],
					flags: V2,
					message_reference: {
						message_id: "50",
						fail_if_not_exists: false,
					},
				}),
				files: [],
			},
		]);
		await text("shown");
		expect(
			(sent[1] as { body: { components: { content: string }[] } }).body
				.components[0]!.content,
		).toBe("<:success:0> shown <@9>");
	});

	it("an edit with a layout clears a legacy message's content and embeds; a legacy edit doesn't", () => {
		expect(
			wireView(layout([textBlock("x")]), { edit: true }),
		).toMatchObject({
			content: null,
			embeds: [],
			flags: V2,
		});
		expect(wireView({ text: raw("x") }, { edit: true })).toEqual(
			wireView({ text: raw("x") }),
		);
	});
});
