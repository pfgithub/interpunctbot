// Lists of cards, as plans/ux-style.md rules 5 and 14 describe them, so every panel lists
// its items the same way: a heading, one container per item whose accent shows its state
// (green on, orange needs fixing, grey off: the words say it too), the item as a section
// with its Edit button beside it and its problem written inside, pages of 5, a select that
// jumps to an item past one page, and one wording for an empty list.

import { MAX_SELECT_OPTION_TEXT, MAX_SELECT_OPTIONS } from "./limits";
import {
	ACCENT,
	container,
	row,
	section,
	textBlock,
	type Block,
	type InnerBlock,
	type Thumbnail,
} from "./layout";
import {
	select,
	type Button,
	type OverflowMenu,
	type SelectOption,
} from "./message";
import { elementPageButtons, pageOf } from "./paging";
import { Plain, type Catalog, type PlainLike, type TextLike } from "./i18n";
import { str } from "./text-tree";

/** Cards per page. */
export const CARD_PAGE_SIZE = 5;

/** An item's state: its card's accent, which the card's words say too (rule 5). */
export type CardState = "on" | "warning" | "off";

const ACCENTS: { readonly [S in CardState]: number } = {
	on: ACCENT.on,
	warning: ACCENT.warning,
	off: ACCENT.off,
};

/** One item's card. */
export type ItemCard<M> = {
	/** what the item is and does: 1 to 3 texts, beside the accessory */
	text: TextLike | TextLike[];
	/** default: "warning" with a problem, else "on" */
	state?: CardState;
	/** its Edit button (or another one-tap action, or a thumbnail) */
	accessory?: Button<M> | OverflowMenu<M> | Thumbnail;
	/** what is wrong with it, written inside the card under its text */
	problem?: TextLike;
	/** more blocks inside the card, after the problem (a row of buttons, small print) */
	more?: InnerBlock<M>[];
};

/** An item as a container: its text (as a section with the accessory), its problem, the rest. */
export function itemCard<M>(c: ItemCard<M>): Block<M> {
	const texts = Array.isArray(c.text) ? c.text : [c.text];
	const state = c.state ?? (c.problem === undefined ? "on" : "warning");
	return container<M>({ accent: ACCENTS[state] }, [
		c.accessory ? section<M>(texts, c.accessory) : textBlock(texts[0]!),
		// a section holds 1 to 3 texts; without an accessory the others follow it
		...(c.accessory ? [] : texts.slice(1).map((t) => textBlock(t))),
		...(c.problem === undefined ? [] : [textBlock(c.problem)]),
		...(c.more ?? []),
	]);
}

export type CardListOpts<T, M> = {
	items: readonly T[];
	/** the page to show, counting from 1; a page past the end shows the last one */
	page: number;
	card: (item: T, index: number) => ItemCard<M>;
	/** the element message of a press that shows page n (from 1): Previous and Next */
	pageTo: (page: number) => M;
	/**
	 * Past one page: a select that jumps to an item's page. Up to 25 items it lists each
	 * item (`label`); past that, each page by its first and last item. `on` is the select's
	 * message: the element gets the chosen value appended, and jumpPage reads the page from it.
	 */
	jump?: {
		placeholder: PlainLike;
		label: (item: T, index: number) => PlainLike;
		on: M;
	};
	/** above the cards, with the counts in the area's words: "### Ranks · 12" */
	heading?: TextLike;
	/**
	 * the list with no items: "No `things` yet." (things in the plural, "ranks"), and the
	 * button that adds the first one beside it (rule 14: an empty list starts the setup)
	 */
	empty: { things: PlainLike; start?: Button<M> };
	/** cards per page: CARD_PAGE_SIZE unless given */
	size?: number;
};

/** A select option's text, cut to Discord's 100 characters. */
const optionText = (p: PlainLike): Plain =>
	new Plain({
		k: "cut",
		max: MAX_SELECT_OPTION_TEXT,
		node: p instanceof Plain ? p.node : str(p),
	});

/**
 * The jump select's options: the items themselves when they fit in one select, else one
 * option per page. Each value is the index of the first item it jumps to.
 */
function jumpOptions<T>(
	t: Catalog,
	items: readonly T[],
	size: number,
	label: (item: T, index: number) => PlainLike,
	page: number,
): SelectOption[] {
	if (items.length <= MAX_SELECT_OPTIONS)
		return items.map((item, i) => ({
			label: optionText(label(item, i)),
			value: String(i),
			default: Math.floor(i / size) + 1 === page,
		}));
	const pages = Math.ceil(items.length / size);
	return Array.from(
		{ length: Math.min(pages, MAX_SELECT_OPTIONS) },
		(_, p) => {
			const first = p * size;
			const last = Math.min(first + size, items.length) - 1;
			return {
				label: optionText(t.framework.cardList.pageOption(p + 1)),
				description: optionText(
					t.framework.cardList.range(
						label(items[first]!, first),
						label(items[last]!, last),
					),
				),
				value: String(first),
				default: p + 1 === page,
			};
		},
	);
}

/**
 * The page a jump select's chosen value shows (its first item's index, from cardList), or
 * undefined for a value that isn't one.
 */
export function jumpPage(
	value: string | undefined,
	size = CARD_PAGE_SIZE,
): number | undefined {
	if (value === undefined || !/^\d+$/.test(value)) return undefined;
	return Math.floor(Number(value) / size) + 1;
}

/**
 * A panel's list as blocks to put in its layout: the heading, the jump select (past one
 * page), this page's cards, and the page row; or the empty state. `page` and `pages` are
 * what was shown (a page past the end shows the last).
 */
export function cardList<T, M>(
	t: Catalog,
	o: CardListOpts<T, M>,
): { blocks: Block<M>[]; page: number; pages: number } {
	const size = o.size ?? CARD_PAGE_SIZE;
	const heading = o.heading === undefined ? [] : [textBlock(o.heading)];
	if (!o.items.length) {
		const none = t.framework.cardList.empty(o.empty.things);
		return {
			blocks: [
				...heading,
				o.empty.start
					? section<M>(none, o.empty.start)
					: textBlock(none),
			],
			page: 1,
			pages: 1,
		};
	}
	const { items, page, pages, first } = pageOf(o.items, o.page, size);
	const jump = o.jump;
	return {
		blocks: [
			...heading,
			...(jump && pages > 1
				? [
						row<M>(
							select<M>({
								placeholder: jump.placeholder,
								options: jumpOptions(
									t,
									o.items,
									size,
									jump.label,
									page,
								),
								on: jump.on,
								// the one cast: select's spec doesn't narrow to `on` for an unknown M
							} as Parameters<typeof select<M>>[0]),
						),
					]
				: []),
			...items.map((item, i) => itemCard(o.card(item, first + i))),
			...elementPageButtons<M>(t, page, pages, o.pageTo),
		],
		page,
		pages,
	};
}
