// Discord's collapsible, overflow menu and color picker in the framework: their JSON, the
// positions of the menu items' custom_ids, how they count toward the 40 components, the
// limits refused, and a color picker's value on ctx.input.

import * as d from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import {
	collapsible,
	container,
	fitsLimits,
	layout,
	resolveLayoutActions,
	row,
	section,
	textBlock,
	wireLayout,
} from "../../../../src/bot/framework/layout";
import {
	button,
	overflowMenu,
	type MenuItem,
} from "../../../../src/bot/framework/message";
import {
	colorPicker,
	labelled,
	wireModal,
} from "../../../../src/bot/framework/modal";
import { readInput } from "../../../../src/bot/framework/input";

const T = d.ComponentType;

const items = (n: number): MenuItem<never>[] =>
	Array.from({ length: n }, (_, i) => ({
		label: `Item ${i}`,
		customId: `I${i}`,
	}));

describe("collapsibles", () => {
	it("become Discord's JSON: each part's label, description, whether it starts open, its blocks", () => {
		const json = wireLayout(
			layout([
				collapsible(
					{
						label: "First",
						description: "Under the label",
						expanded: true,
						blocks: [
							textBlock("inside"),
							row(button({ label: "Go", customId: "GO" })),
						],
					},
					{ label: "Second", blocks: [textBlock("more")] },
				),
			]),
		);
		expect(json.components).toEqual([
			{
				type: T.Collapsible,
				items: [
					{
						label: "First",
						description: "Under the label",
						expanded: true,
						components: [
							{ type: T.TextDisplay, content: "inside" },
							{
								type: T.ActionRow,
								components: [
									{
										type: T.Button,
										style: d.ButtonStyle.Secondary,
										label: "Go",
										custom_id: "#0#GO",
									},
								],
							},
						],
					},
					{
						label: "Second",
						components: [{ type: T.TextDisplay, content: "more" }],
					},
				],
			},
		]);
	});

	it("go in a container, and count themselves and their blocks (not their parts) toward 40", () => {
		// a container, a collapsible and 38 texts in its part: 40
		const fold = (n: number) =>
			layout([
				container({}, [
					collapsible({
						label: "Part",
						blocks: Array.from({ length: n }, () => textBlock("x")),
					}),
				]),
			]);
		expect(fitsLimits(fold(38))).toBe(true);
		expect(fitsLimits(fold(39))).toBe(false);
	});

	it("refuse what Discord would refuse", () => {
		expect(() => wireLayout(layout([collapsible()]))).toThrow(
			"a collapsible has 1 to 10 items",
		);
		const part = { label: "P", blocks: [textBlock("x")] };
		expect(() =>
			wireLayout(layout([collapsible(...Array(11).fill(part))])),
		).toThrow("a collapsible has 1 to 10 items");
		expect(() =>
			wireLayout(layout([collapsible({ label: "Empty", blocks: [] })])),
		).toThrow("a collapsible's item has 1 or more blocks");
	});

	it("cut a label to 100 characters", () => {
		const json = wireLayout(
			layout([
				collapsible({
					label: "a".repeat(150),
					blocks: [textBlock("x")],
				}),
			]),
		);
		const c = json.components[0] as d.APICollapsibleComponent;
		expect(c.items[0]!.label).toHaveLength(100);
	});
});

describe("overflow menus", () => {
	it("become Discord's JSON in a row and beside a text, each action item positioned", () => {
		const json = wireLayout(
			layout([
				section(
					"An item",
					overflowMenu(
						{
							items: [
								{ label: "Edit", emoji: "✏️", customId: "E" },
							],
						},
						{
							label: "Danger",
							items: [
								{
									label: "Remove",
									description: "No undo",
									danger: true,
									customId: "R",
								},
							],
						},
					),
				),
				row(
					button({ label: "Save", customId: "S" }),
					overflowMenu({
						items: [
							{ label: "Site", url: "https://interpunct.info" },
							{ label: "Off", disabled: true, customId: "O" },
						],
					}),
				),
			]),
		);
		expect(json.components).toEqual([
			{
				type: T.Section,
				components: [{ type: T.TextDisplay, content: "An item" }],
				accessory: {
					type: T.OverflowMenu,
					groups: [
						{
							components: [
								{
									type: T.MenuActionItem,
									label: "Edit",
									emoji: { name: "✏️" },
									custom_id: "#0#E",
								},
							],
						},
						{
							label: "Danger",
							components: [
								{
									type: T.MenuActionItem,
									label: "Remove",
									description: "No undo",
									style: d.MenuActionItemStyle.Danger,
									custom_id: "#1#R",
								},
							],
						},
					],
				},
			},
			{
				type: T.ActionRow,
				components: [
					{
						type: T.Button,
						style: d.ButtonStyle.Secondary,
						label: "Save",
						custom_id: "#2#S",
					},
					{
						type: T.OverflowMenu,
						groups: [
							{
								components: [
									{
										type: T.MenuActionItem,
										label: "Site",
										style: d.MenuActionItemStyle.Link,
										url: "https://interpunct.info",
									},
									{
										type: T.MenuActionItem,
										label: "Off",
										disabled: true,
										custom_id: "#3#O",
									},
								],
							},
						],
					},
				],
			},
		]);
	});

	it("carry an element's messages, encoded as its buttons' are", () => {
		const l = layout<{ t: string }>([
			row(
				overflowMenu<{ t: string }>({
					items: [{ label: "A", on: { t: "a" } }],
				}),
			),
		]);
		const resolved = resolveLayoutActions(l, (m) => `E|${m.t}`);
		const json = wireLayout(resolved);
		const menu = (
			json
				.components[0] as d.APIActionRowComponent<d.APIOverflowMenuComponent>
		).components[0]!;
		expect(menu.groups[0]!.components[0]).toMatchObject({
			custom_id: "#0#E|a",
		});
	});

	it("count the menu and each item toward 40", () => {
		// 1 row + 1 menu + 8 items + 30 texts: 40
		const menu = (texts: number) =>
			layout([
				row(overflowMenu({ items: items(8) })),
				...Array.from({ length: texts }, () => textBlock("x")),
			]);
		expect(fitsLimits(menu(30))).toBe(true);
		expect(fitsLimits(menu(31))).toBe(false);
	});

	it("refuse what Discord would refuse", () => {
		expect(() =>
			wireLayout(layout([row(overflowMenu({ items: items(9) }))])),
		).toThrow("an overflow menu has at most 8 items");
		expect(() =>
			wireLayout(
				layout([
					row(
						overflowMenu(
							{ items: items(5) },
							{ label: "More", items: items(4) },
						),
					),
				]),
			),
		).toThrow("an overflow menu has at most 8 items");
		expect(() => wireLayout(layout([row(overflowMenu())]))).toThrow(
			"an overflow menu has groups of 1 or more items",
		);
		expect(() =>
			wireLayout(layout([row(overflowMenu({ items: [] }))])),
		).toThrow("an overflow menu has groups of 1 or more items");
	});
});

describe("color pickers", () => {
	it("are labelled inputs: a default color, and whether one is required", () => {
		const json = wireModal({
			title: "Color",
			customId: "M",
			items: [
				labelled({
					label: "Accent",
					key: "accent",
					input: colorPicker({ default: 0x5865f2, required: false }),
				}),
			],
		});
		expect(json.components).toEqual([
			{
				type: T.Label,
				label: "Accent",
				component: {
					type: T.ColorPicker,
					custom_id: "accent",
					default: 0x5865f2,
					required: false,
				},
			},
		]);
	});

	it("refuse a default that isn't a color", () => {
		const picker = (n: number) => () =>
			wireModal({
				title: "Color",
				customId: "M",
				items: [
					labelled({
						label: "Accent",
						key: "accent",
						input: colorPicker({ default: n }),
					}),
				],
			});
		expect(picker(0xffffff)).not.toThrow();
		for (const bad of [-1, 0x1000000, 1.5])
			expect(picker(bad)).toThrow(
				"a color picker's default is 0 to 0xffffff",
			);
	});

	it("give their color on ctx.input, or null when left empty", () => {
		const submitted = (value: number | null) =>
			readInput({
				type: d.InteractionType.ModalSubmit,
				data: {
					custom_id: "M",
					components: [
						{
							type: T.Label,
							component: {
								type: T.ColorPicker,
								custom_id: "accent",
								value,
							},
						},
					],
				},
			} as unknown as d.APIInteraction)!;
		expect(submitted(0x57f287).input.color("accent")).toBe(0x57f287);
		expect(submitted(null).input.color("accent")).toBeNull();
		// a color isn't text: nothing appended to the custom_id's parts
		expect(submitted(0x57f287).parts).toEqual([]);
		expect(() => submitted(1).input.text("accent")).toThrow(
			"modal field accent: color, not text",
		);
	});
});
