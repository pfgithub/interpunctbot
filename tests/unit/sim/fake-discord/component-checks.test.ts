// The fake Discord's rules for collapsibles, overflow menus and color pickers
// (sim/fake-discord/checks.ts): what Discord refuses with 400 Invalid Form Body.

import { describe, expect, it } from "vitest";
import {
	checkMessageBody,
	checkModal,
} from "../../../../sim/fake-discord/checks";

const V2 = 1 << 15;
const text = { type: 10, content: "x" };
const action = (n: number) => ({
	type: 26,
	label: `A${n}`,
	custom_id: `a${n}`,
});
const menu = (...groups: object[]) => ({ type: 25, groups });
const row = (...components: object[]) => ({ type: 1, components });
const fold = (...items: object[]) => ({ type: 24, items });

/** The 400's reason for a v2 message of `components`, or undefined if Discord takes it. */
function refused(components: object[], flags = V2): string | undefined {
	try {
		checkMessageBody({ components, flags });
		return undefined;
	} catch (e) {
		return (e as Error).message;
	}
}

describe("the fake Discord's component rules", () => {
	it("takes a collapsible and an overflow menu as Discord does", () => {
		expect(
			refused([
				fold(
					{
						label: "One",
						components: [
							text,
							row(menu({ components: [action(1)] })),
						],
					},
					{
						label: "Two",
						description: "More",
						expanded: true,
						components: [text],
					},
				),
				{
					type: 9,
					components: [text],
					accessory: menu(
						{ components: [action(2)] },
						{
							label: "Links",
							components: [
								{
									type: 26,
									style: 3,
									label: "Site",
									url: "https://example.com",
								},
							],
						},
					),
				},
			]),
		).toBeUndefined();
	});

	it("refuses a collapsible without parts, a part without a label or components, and one inside another", () => {
		expect(refused([fold()])).toContain("collapsible: 1 to 10 items");
		expect(
			refused([
				fold(...Array(11).fill({ label: "P", components: [text] })),
			]),
		).toContain("collapsible: 1 to 10 items");
		expect(refused([fold({ components: [text] })])).toContain(
			"collapsible item label",
		);
		expect(refused([fold({ label: "P", components: [] })])).toContain(
			"collapsible item: no components",
		);
		expect(
			refused([
				fold({
					label: "P",
					components: [fold({ label: "Q", components: [text] })],
				}),
			]),
		).toContain("collapsible item: only rows");
	});

	it("refuses an overflow menu of more than 8 items, an empty group, or one in a legacy message", () => {
		expect(
			refused([
				row(
					menu({
						components: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(action),
					}),
				),
			]),
		).toContain("overflow menu: more than 8 items");
		expect(
			refused([
				row(
					menu(
						{ components: [1, 2, 3, 4, 5].map(action) },
						{ components: [6, 7, 8, 9].map(action) },
					),
				),
			]),
		).toContain("overflow menu: more than 8 items");
		expect(refused([row(menu({ components: [] }))])).toContain(
			"overflow menu group: no items",
		);
		expect(refused([row(menu({ components: [action(1)] }))], 0)).toContain(
			"an overflow menu needs IS_COMPONENTS_V2",
		);
	});

	it("refuses a menu item with both a custom_id and a url, or neither", () => {
		expect(
			refused([
				row(
					menu({
						components: [
							{
								type: 26,
								style: 3,
								label: "L",
								url: "https://x",
								custom_id: "x",
							},
						],
					}),
				),
			]),
		).toContain("a link has a url and no custom_id");
		expect(
			refused([row(menu({ components: [{ type: 26, label: "A" }] }))]),
		).toContain("an action has a custom_id and no url");
	});

	it("puts a button and an overflow menu in one row, never a select with either", () => {
		expect(
			refused([
				row(
					{ type: 2, style: 2, label: "B", custom_id: "b" },
					menu({ components: [action(1)] }),
				),
			]),
		).toBeUndefined();
		expect(
			refused([
				row(
					{ type: 3, custom_id: "s", options: [] },
					menu({ components: [action(1)] }),
				),
			]),
		).toContain("a select menu is alone in its row");
	});

	it("counts an overflow menu and its items, a collapsible and its parts' components, toward 40", () => {
		// a row, a menu and 8 items (10), and 30 texts: 40
		const withMenu = (texts: number) => [
			row(menu({ components: [1, 2, 3, 4, 5, 6, 7, 8].map(action) })),
			...Array(texts).fill(text),
		];
		expect(refused(withMenu(30))).toBeUndefined();
		expect(refused(withMenu(31))).toContain("more than 40 components");
		// a collapsible (1) and 39 texts in one part: the part itself doesn't count
		const withFold = (texts: number) => [
			fold({ label: "P", components: Array(texts).fill(text) }),
		];
		expect(refused(withFold(39))).toBeUndefined();
		expect(refused(withFold(40))).toContain("more than 40 components");
	});

	it("refuses a color picker whose default isn't a color", () => {
		const modal = (value: unknown) => () =>
			checkModal({
				title: "T",
				custom_id: "m",
				components: [
					{
						type: 18,
						label: "Color",
						component: { type: 28, custom_id: "c", default: value },
					},
				],
			});
		expect(modal(0xffffff)).not.toThrow();
		expect(modal(0x1000000)).toThrow("color picker default");
		expect(modal("#fff")).toThrow("color picker default");
	});
});
