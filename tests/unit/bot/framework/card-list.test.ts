// Lists of cards (card-list.ts): a card per item with its state's accent, pages of 5, the
// jump select past one page, the empty state; and the layout budget helpers (layout.ts).

import { describe, expect, it } from "vitest";
import { en } from "../../../../src/bot/catalogs";
import {
	cardList,
	itemCard,
	jumpPage,
} from "../../../../src/bot/framework/card-list";
import {
	ACCENT,
	fitsLimits,
	layout,
	layoutSize,
	mostThatFit,
	textBlock,
	wireLayout,
	type Block,
} from "../../../../src/bot/framework/layout";
import { button } from "../../../../src/bot/framework/message";
import { helpButton } from "../../../../src/bot/framework/docs/command-docs";

type Msg = { t: "edit"; i: number } | { t: "page"; to: number } | { t: "jump" };

const names = (n: number) => Array.from({ length: n }, (_, i) => `item ${i}`);

const list = (items: string[], page = 1) =>
	cardList<string, Msg>(en, {
		items,
		page,
		card: (name, i) => ({
			text: name,
			...(i % 3 === 1 && { problem: `${name} is broken` }),
			...(i % 3 === 2 && { state: "off" as const }),
			accessory: button<Msg>({ label: "Edit", on: { t: "edit", i } }),
		}),
		pageTo: (to) => ({ t: "page", to }),
		jump: {
			placeholder: "Jump to an item",
			label: (name) => name,
			on: { t: "jump" },
		},
		heading: "### Items",
		empty: { things: "items" },
	});

const containers = (blocks: Block<Msg>[]) =>
	blocks.filter((b) => b.type === "container");

describe("cardList", () => {
	it("one card per item, its accent from its state: on, warning with a problem, off", () => {
		const { blocks, page, pages } = list(names(3));
		expect([page, pages]).toEqual([1, 1]);
		const cards = containers(blocks);
		expect(cards.map((c) => c.accent)).toEqual([
			ACCENT.on,
			ACCENT.warning,
			ACCENT.off,
		]);
		// the problem is written inside its card, under the item
		expect(cards[1]!.blocks.map((b) => b.type)).toEqual([
			"section",
			"text",
		]);
		// one page: no jump select and no page row
		expect(blocks.some((b) => b.type === "row")).toBe(false);
	});

	it("pages of 5 with a page row, and a jump select listing each item", () => {
		const { blocks, page, pages } = list(names(12), 3);
		expect([page, pages]).toEqual([3, 3]);
		expect(containers(blocks)).toHaveLength(2);
		const rows = blocks.filter((b) => b.type === "row");
		expect(rows).toHaveLength(2);
		const jump = rows[0]!.row[0];
		expect(jump.type).toBe("select");
		if (jump.type !== "select") return;
		expect(jump.options).toHaveLength(12);
		// the items of the page shown are chosen
		expect(
			jump.options.filter((o) => o.default).map((o) => o.value),
		).toEqual(["10", "11"]);
		expect(jumpPage("11")).toBe(3);
		expect(jumpPage("4")).toBe(1);
		expect(jumpPage("x")).toBeUndefined();
		expect(fitsLimits(layout(blocks))).toBe(true);
	});

	it("past 25 items, the jump select lists the pages", () => {
		const { blocks } = list(names(60), 2);
		const jump = blocks.find((b) => b.type === "row")!;
		if (jump.type !== "row" || jump.row[0].type !== "select")
			throw new Error("no jump select");
		const options = jump.row[0].options;
		expect(options).toHaveLength(12);
		expect(options[1]).toMatchObject({ value: "5", default: true });
		expect(jumpPage(options[1]!.value)).toBe(2);
	});

	it("a page past the end shows the last one", () => {
		expect(list(names(7), 9).page).toBe(2);
	});

	it("an empty list: one wording, with the button that adds the first", () => {
		expect(list([]).blocks).toEqual([
			textBlock("### Items"),
			textBlock(en.framework.cardList.empty("items")),
		]);
		const started = cardList<string, Msg>(en, {
			items: [],
			page: 1,
			card: (text) => ({ text }),
			pageTo: (to) => ({ t: "page", to }),
			empty: {
				things: "items",
				start: button<Msg>({ label: "Add", on: { t: "jump" } }),
			},
		});
		expect(started.blocks.map((b) => b.type)).toEqual(["section"]);
	});

	it("a card without an accessory is text blocks", () => {
		const card = itemCard<Msg>({ text: ["a", "b"] });
		if (card.type !== "container") throw new Error("not a container");
		expect(card.blocks.map((b) => b.type)).toEqual(["text", "text"]);
	});
});

describe("layout budget", () => {
	const many = (n: number) =>
		layout(Array.from({ length: n }, (_, i) => textBlock(`line ${i}`)));

	it("layoutSize counts components and text as Discord does", () => {
		expect(layoutSize(many(3))).toEqual({ components: 3, textLength: 18 });
		expect(() => wireLayout(many(41))).toThrow();
		expect(layoutSize(many(41)).components).toBe(41);
	});

	it("mostThatFit: the most parts that fit in a message", () => {
		expect(mostThatFit(100, many)).toBe(40);
		expect(mostThatFit(10, many)).toBe(10);
	});
});

describe("helpButton", () => {
	it("opens a help page by its path; none when the path doesn't fit a custom_id", () => {
		expect(helpButton(en, "/help/channels/purge")).toMatchObject({
			customId: "HELP_PAGE|/help/channels/purge",
		});
		expect(helpButton(en, "/" + "x".repeat(100))).toBeUndefined();
	});
});
