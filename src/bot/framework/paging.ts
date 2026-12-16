// Paged lists, as plans/ux-style.md rule 14 describes them: a page of the items and the
// Previous / "Page 2 of 5" / Next row, so each feature pages the same way.

import { row, type InnerBlock } from "./layout";
import { button, type Button } from "./message";
import type { Catalog, PlainLike } from "./i18n";

/** Items per page of a text list. */
const PAGE_SIZE = 10;

/** One page of `items`, `size` to a page (pages count from 1): a page past the end shows the last one. */
export function pageOf<T>(
	items: readonly T[],
	wanted: number,
	size = PAGE_SIZE,
): { items: T[]; page: number; pages: number; first: number } {
	const pages = Math.max(1, Math.ceil(items.length / size));
	const page = Math.min(Math.max(Math.floor(wanted), 1), pages);
	const first = (page - 1) * size;
	return { items: items.slice(first, first + size), page, pages, first };
}

/**
 * Previous, `label` (disabled, never pressed: "Page 2 of 5" unless given) and Next, or
 * nothing with one page. `press(n)` is what a press that shows page n carries, an element's
 * message or a route's `{ customId }`; the label carries `press(labelAt)`.
 */
function pageRow<M>(
	t: Catalog,
	page: number,
	pages: number,
	press: (n: number) => { on: M } | { customId: string },
	labelAt: number,
	label: PlainLike = t.framework.paging.page(page, pages),
): InnerBlock<M>[] {
	if (pages <= 1) return [];
	const paging = t.framework.paging;
	// the one cast: button's spec doesn't narrow to `on` for an unknown M
	const pageButton = (
		spec: { label: PlainLike; emoji?: string; disabled: boolean },
		n: number,
	) => button<M>({ ...spec, ...press(n) } as Parameters<typeof button<M>>[0]);
	const buttons: Button<M>[] = [
		pageButton(
			{ label: paging.previous, emoji: "◀️", disabled: page === 1 },
			page - 1,
		),
		pageButton({ label, disabled: true }, labelAt),
		pageButton(
			{ label: paging.next, emoji: "▶️", disabled: page === pages },
			page + 1,
		),
	];
	return [row<M>(...buttons)];
}

/**
 * The page row of a route's list: `id(n)` is the custom_id of a press that shows page n
 * (0: the label).
 */
export function pageButtons(
	t: Catalog,
	page: number,
	pages: number,
	id: (n: number) => string,
): InnerBlock<never>[] {
	return pageRow<never>(t, page, pages, (n) => ({ customId: id(n) }), 0);
}

/**
 * The page row of an element's list: `to(n)` is the message of a press that shows page n
 * (the label's is this page's).
 */
export function elementPageButtons<M>(
	t: Catalog,
	page: number,
	pages: number,
	to: (n: number) => M,
	label?: PlainLike,
): InnerBlock<M>[] {
	return pageRow<M>(t, page, pages, (n) => ({ on: to(n) }), page, label);
}
