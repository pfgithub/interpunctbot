// Paged lists, as plans/ux-style.md rule 14 describes them: a page of the items and the
// Previous / "Page 2 of 5" / Next row, so each feature pages the same way.

import { row, type InnerBlock } from "./layout";
import { button } from "./message";

/** Items per page of a text list. */
const PAGE_SIZE = 10;

/** One page of `items`: a page past the end shows the last one. */
export function pageOf<T>(
	items: readonly T[],
	wanted: number,
): { items: T[]; page: number; pages: number } {
	const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
	const page = Math.min(Math.max(Math.floor(wanted), 1), pages);
	return {
		items: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
		page,
		pages,
	};
}

/**
 * Previous, "Page 2 of 5" (disabled, a label) and Next, or nothing with one page.
 * `id(n)` is the custom_id of a press that shows page n (0: the label, never pressed).
 */
export function pageButtons(
	page: number,
	pages: number,
	id: (n: number) => string,
): InnerBlock<never>[] {
	if (pages <= 1) return [];
	return [
		row(
			button({
				label: "Previous",
				emoji: "◀️",
				style: "secondary",
				disabled: page === 1,
				customId: id(page - 1),
			}),
			button({
				label: `Page ${page} of ${pages}`,
				style: "secondary",
				disabled: true,
				customId: id(0),
			}),
			button({
				label: "Next",
				emoji: "▶️",
				style: "secondary",
				disabled: page === pages,
				customId: id(page + 1),
			}),
		),
	];
}
