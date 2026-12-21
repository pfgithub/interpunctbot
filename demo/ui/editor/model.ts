// The components editor's document model (demo/ui/editor/page.ts draws and edits it): every part
// of a message or modal carries a key (`_k`), so a part keeps its identity as it moves and the
// canvas can animate it. Removing a part keeps the document valid (a section without its
// button is plain text again; a row or a gallery left empty goes), and `dropSpots` lists every
// document a dragged part could be dropped into. Plain functions on plain data
// (tests/unit/demo/ui/editor/model.test.ts).

import {
	COMPONENT as C,
	FLAG,
	type Component,
	type Embed,
} from "../../../sim/flow/view.ts";
import {
	MAX_COLLAPSIBLE_ITEMS,
	MAX_GALLERY_ITEMS,
	MAX_MENU_ITEMS,
	MAX_ROW_BUTTONS,
	MAX_SECTION_TEXTS,
	MAX_SELECT_OPTIONS,
} from "../../../src/bot/framework/limits.ts";

/**
 * A gallery's image, a select's option, a collapsible's part (`label`, `components`) or an
 * overflow menu's group (`components`: its items).
 */
export type Item = {
	_k?: string;
	media?: { url: string };
	description?: string;
	spoiler?: boolean;
	label?: string;
	value?: string;
	emoji?: Component["emoji"];
	default?: boolean;
	expanded?: boolean;
	components?: Part[];
};
export type Part = Component & { _k?: string };
/** Anything with a key: a component, an image, an option, a collapsible's part, a menu's group. */
export type Keyed = Part | Item;

export type MessageDoc = {
	content?: string;
	embeds?: Embed[];
	components?: Part[];
	flags?: number;
};
export type ModalDoc = {
	title: string;
	custom_id?: string;
	components: Part[];
};
export type Doc = MessageDoc | ModalDoc;

export function isModal(d: Doc): d is ModalDoc {
	return "title" in d;
}

export function isV2(d: Doc): boolean {
	return !isModal(d) && ((d.flags ?? 0) & FLAG.V2) !== 0;
}

/** Discord's limits on how many parts a part holds. */
const LIMITS = {
	row: MAX_ROW_BUTTONS,
	sectionTexts: MAX_SECTION_TEXTS,
	gallery: MAX_GALLERY_ITEMS,
	options: MAX_SELECT_OPTIONS,
	folds: MAX_COLLAPSIBLE_ITEMS,
	menu: MAX_MENU_ITEMS,
};

// ---------------------------------------------------------------- keys

/** The lists a part's children are in, and its single children. */
const LISTS = ["components", "items", "options", "groups"] as const;
const SINGLES = ["accessory", "component"] as const;

function children(x: Keyed): Keyed[] {
	const o = x as Record<string, unknown>;
	const out: Keyed[] = [];
	for (const f of LISTS)
		if (Array.isArray(o[f])) out.push(...(o[f] as Keyed[]));
	for (const f of SINGLES)
		if (o[f] && typeof o[f] === "object") out.push(o[f]);
	return out;
}

function walk(list: Keyed[], fn: (x: Keyed) => void): void {
	for (const x of list) {
		fn(x);
		walk(children(x), fn);
	}
}

/** Gives parts keys: one per editor, so no two of its parts share one. */
export type Keys = {
	/** Gives every part that has none a key (in place), and returns the document. */
	assign<D extends Doc>(d: D): D;
};

export function createKeys(): Keys {
	let last = 0;
	return {
		assign(d) {
			walk(d.components ?? [], (x) => {
				// keys from a pasted document could clash with ours: counted past
				const n = /^k(\d+)$/.exec(x._k ?? "")?.[1];
				if (n) last = Math.max(last, Number(n));
			});
			walk(d.components ?? [], (x) => {
				x._k ??= `k${++last}`;
			});
			return d;
		},
	};
}

/** The JSON without the keys (what Discord gets). */
export function stripKeys<T>(x: T): T {
	return JSON.parse(
		JSON.stringify(x, (k, v: unknown) => (k === "_k" ? undefined : v)),
	) as T;
}

export function allKeys(d: Doc): Set<string> {
	const out = new Set<string>();
	walk(d.components ?? [], (x) => {
		if (x._k) out.add(x._k);
	});
	return out;
}

/** `base`, or `base` with a number after it, whichever no part of `d` has. */
function uniqueKey(d: Doc, base: string): string {
	const used = allKeys(d);
	if (!used.has(base)) return base;
	for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}

// ---------------------------------------------------------------- finding parts

/** Where a part is: in a list (`field` of `owner`, or of the document) or a single child. */
export type Place = {
	owner: Part | null;
	field: string;
	index: number;
	part: Keyed;
};

export function find(d: Doc, key: string): Place | undefined {
	return locate(d, key)?.place;
}

function get(d: Doc, key: string): Keyed | undefined {
	return find(d, key)?.part;
}

/** A part's path in the JSON ("components/0/accessory"), as the inspector names parts. */
export function pathOf(d: Doc, key: string): string | undefined {
	return locate(d, key)?.path;
}

/** Where the part with `key` is, and its path in the JSON. */
function locate(
	d: Doc,
	key: string,
): { place: Place; path: string } | undefined {
	const look = (
		owner: Part | null,
		o: Record<string, unknown>,
		at: string,
	): { place: Place; path: string } | undefined => {
		for (const field of LISTS) {
			const list = o[field];
			if (!Array.isArray(list)) continue;
			for (let index = 0; index < list.length; index++) {
				const part = list[index] as Keyed;
				const path = `${at}${field}/${index}`;
				if (part._k === key)
					return { place: { owner, field, index, part }, path };
				const inner = look(part as Part, part, `${path}/`);
				if (inner) return inner;
			}
		}
		for (const field of SINGLES) {
			const part = o[field] as Keyed | undefined;
			if (!part || typeof part !== "object") continue;
			const path = `${at}${field}`;
			if (part._k === key)
				return { place: { owner, field, index: -1, part }, path };
			const inner = look(part as Part, part, `${path}/`);
			if (inner) return inner;
		}
		return undefined;
	};
	return look(null, d, "");
}

/** The key of the part at a path, if there is one. */
export function keyAt(d: Doc, path: string): string | undefined {
	let o: unknown = d;
	for (const k of path.split("/")) {
		if (!o || typeof o !== "object" || !Object.hasOwn(o, k))
			return undefined;
		// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn)
		o = (o as Record<string, unknown>)[k];
	}
	return (o as Keyed | undefined)?._k;
}

function listOf(d: Doc, owner: Part | null, field: string): Keyed[] {
	const o = (owner ?? d) as Record<string, unknown>;
	// eslint-disable-next-line local/no-proto-key-lookup -- field is one of our list names (LISTS)
	if (!Array.isArray(o[field])) o[field] = [];
	// eslint-disable-next-line local/no-proto-key-lookup -- field is one of our list names (LISTS)
	return o[field] as Keyed[];
}

// ---------------------------------------------------------------- kinds

const SELECTS: readonly number[] = [
	C.STRING_SELECT,
	C.USER_SELECT,
	C.ROLE_SELECT,
	C.MENTIONABLE_SELECT,
	C.CHANNEL_SELECT,
];

export function isSelect(c: Keyed | undefined): boolean {
	return !!c && "type" in c && SELECTS.includes(c.type);
}

/**
 * What a dragged part is, for where it may go: a button (or an overflow menu, which goes
 * where buttons go), an image, a select's option, a text, a block, a collapsible's part
 * ("fold") or an overflow menu's item.
 */
export type Kind =
	"button" | "image" | "option" | "text" | "block" | "fold" | "menuItem";

export function kindOf(x: Keyed): Kind {
	if (!("type" in x)) {
		if ("media" in x) return "image";
		// a menu's group has components too, but isn't dragged
		return "components" in x ? "fold" : "option";
	}
	switch (x.type) {
		case C.BUTTON:
		case C.OVERFLOW_MENU:
			return "button";
		case C.MENU_ACTION_ITEM:
			return "menuItem";
		case C.THUMBNAIL:
			return "image";
		case C.TEXT_DISPLAY:
			return "text";
		default:
			return "block";
	}
}

/** A row of buttons (and overflow menus), not a select's. */
function isButtonRow(c: Keyed): boolean {
	return (
		"type" in c &&
		c.type === C.ROW &&
		(c.components ?? []).every(
			(x) => x.type === C.BUTTON || x.type === C.OVERFLOW_MENU,
		)
	);
}

/** Whether `x` is a collapsible's part (which holds blocks, as a container does). */
export function isFold(d: Doc, x: Keyed | null | undefined): boolean {
	if (!x || "type" in x || !x._k) return false;
	return find(d, x._k)?.owner?.type === C.COLLAPSIBLE;
}

/** What a collapsible's part may hold. */
const IN_FOLD: readonly number[] = [
	C.ROW,
	C.SECTION,
	C.TEXT_DISPLAY,
	C.MEDIA_GALLERY,
	C.FILE,
	C.SEPARATOR,
];

/** An image as a gallery's item, keeping its key. */
function asItem(x: Keyed): Item {
	const { _k, media, description, spoiler } = x as Item;
	return {
		_k,
		media: media ?? { url: "" },
		...(description === undefined ? {} : { description }),
		...(spoiler === undefined ? {} : { spoiler }),
	};
}

/** An image as a section's thumbnail, keeping its key. */
function asThumbnail(x: Keyed): Part {
	return { ...asItem(x), type: C.THUMBNAIL };
}

// ---------------------------------------------------------------- removing

/** What a section whose last text went leaves: its button in a row, its thumbnail in a gallery. */
function leftBy(key: string | undefined, acc: Part | undefined): Part[] {
	if (!acc) return [];
	if (acc.type === C.THUMBNAIL)
		return [{ _k: key, type: C.MEDIA_GALLERY, items: [asItem(acc)] }];
	return [{ _k: key, type: C.ROW, components: [acc] }];
}

/**
 * Takes a part out of the document (in place) and returns it. What held it stays valid: a row,
 * gallery, collapsible, overflow menu or menu group left empty goes; a section whose button or
 * thumbnail goes becomes its texts; a section whose last text goes becomes its button in a
 * row, or its thumbnail in a gallery. A label's input isn't removed on its own (undefined).
 * A collapsible's part left empty stays, to drop into.
 */
export function remove(d: Doc, key: string): Keyed | undefined {
	const at = find(d, key);
	if (!at) return undefined;
	const { owner, field, index, part } = at;
	if (field === "component") return undefined;
	if (field === "accessory") {
		// the section becomes its texts
		const sp = find(d, owner!._k!)!;
		listOf(d, sp.owner, sp.field).splice(
			sp.index,
			1,
			...(owner!.components ?? []),
		);
		return part;
	}
	const list = listOf(d, owner, field);
	list.splice(index, 1);
	if (owner && !list.length) {
		// a menu's group: an item (no type) holding components that isn't a collapsible's part
		const group =
			!("type" in owner) && field === "components" && !isFold(d, owner);
		if (
			owner.type === C.ROW ||
			owner.type === C.MEDIA_GALLERY ||
			owner.type === C.COLLAPSIBLE ||
			owner.type === C.OVERFLOW_MENU ||
			group
		)
			remove(d, owner._k!);
		else if (owner.type === C.SECTION) {
			const sp = find(d, owner._k!)!;
			listOf(d, sp.owner, sp.field).splice(
				sp.index,
				1,
				...leftBy(owner._k, owner.accessory),
			);
		}
	}
	return part;
}

// ---------------------------------------------------------------- dropping

/**
 * The lists blocks go in: the document's, and (components v2) each container's and each
 * collapsible's part's (a part is an Item that holds `components`, as a container does).
 */
function blockLists(d: Doc): (Part | null)[] {
	if (!isV2(d)) return [null];
	const top = d.components ?? [];
	const containers = top.filter((c) => c.type === C.CONTAINER);
	const folds = [...top, ...containers.flatMap((c) => c.components ?? [])]
		.filter((c) => c.type === C.COLLAPSIBLE)
		.flatMap((c) => (c.items ?? []) as Part[]);
	return [null, ...containers, ...folds];
}

/** Texts in a block list (not in a section): a button or image beside one makes a section. */
function loneTexts(d: Doc): Part[] {
	return blockLists(d).flatMap((owner) =>
		(owner?.components ?? d.components ?? []).filter(
			(c) => c.type === C.TEXT_DISPLAY,
		),
	);
}

function blockAllowed(d: Doc, owner: Part | null, x: Part): boolean {
	if (isModal(d)) return x.type === C.LABEL || x.type === C.TEXT_DISPLAY;
	if (!isV2(d)) return x.type === C.ROW;
	// a collapsible's part (no type)
	if (owner && !("type" in owner)) return IN_FOLD.includes(x.type);
	return !(owner && x.type === C.CONTAINER);
}

/**
 * Every document `x` could be dropped into, from `base` (the document without it). `open`:
 * the key of the select whose options are showing (an option goes only in it).
 */
export function dropSpots(base: Doc, x: Keyed, open?: string | null): Doc[] {
	const spots = new Spots(base);
	SPOTS[kindOf(x)](spots, x, open);
	return spots.out;
}

/** The documents a drop could make, each a copy of `base` with the part placed. */
class Spots {
	readonly out: Doc[] = [];
	readonly all: Part[];

	constructor(readonly base: Doc) {
		this.all = allParts(base);
	}

	/** A copy of the base, changed by `fn`. */
	add(fn: (d: Doc) => void): void {
		const d = structuredClone(this.base);
		fn(d);
		this.out.push(d);
	}

	/** `make`'s block at every place of every list of blocks (that allows it). */
	blocks(
		make: (d: Doc) => Part,
		allowed: (owner: Part | null) => boolean = () => true,
	): void {
		for (const owner of blockLists(this.base)) {
			if (!allowed(owner)) continue;
			const n = (owner?.components ?? this.base.components ?? []).length;
			for (let i = 0; i <= n; i++)
				this.add((d) => {
					const o = owner ? (get(d, owner._k!) as Part) : null;
					listOf(d, o, "components").splice(i, 0, make(d));
				});
		}
	}

	/** `make`'s part at every place of each owner's `field` list that has room. */
	into(
		owners: (Part | Item)[],
		field: string,
		max: number,
		make: () => Keyed,
	): void {
		for (const owner of owners) {
			// eslint-disable-next-line local/no-proto-key-lookup -- field is one of our list names
			const n = ((owner as Record<string, unknown>)[field] as unknown[])
				.length;
			if (n >= max) continue;
			for (let i = 0; i <= n; i++)
				this.add((d) => {
					listOf(d, get(d, owner._k!) as Part, field).splice(
						i,
						0,
						make(),
					);
				});
		}
	}

	/** Beside each text on its own: the text and `make`'s accessory become a section. */
	beside(make: () => Part): void {
		for (const t of loneTexts(this.base))
			this.add((d) => {
				const at = find(d, t._k!)!;
				listOf(d, at.owner, at.field).splice(at.index, 1, {
					_k: uniqueKey(d, `s-${t._k}`),
					type: C.SECTION,
					components: [at.part as Part],
					accessory: make(),
				});
			});
	}
}

/** Where each kind of part can go. */
const SPOTS: Record<
	Kind,
	(spots: Spots, x: Keyed, open: string | null | undefined) => void
> = {
	button(spots, x) {
		const { base, all } = spots;
		if (isModal(base)) return;
		// an overflow menu needs components v2
		if ((x as Part).type === C.OVERFLOW_MENU && !isV2(base)) return;
		const button = () => structuredClone(x) as Part;
		spots.into(
			all.filter((c) => isButtonRow(c) && c.components?.length),
			"components",
			LIMITS.row,
			button,
		);
		spots.blocks((d) => ({
			_k: uniqueKey(d, `r-${x._k}`),
			type: C.ROW,
			components: [button()],
		}));
		if (isV2(base)) spots.beside(button);
	},
	image(spots, x) {
		const { base, all } = spots;
		if (!isV2(base)) return;
		spots.into(
			all.filter((c) => c.type === C.MEDIA_GALLERY),
			"items",
			LIMITS.gallery,
			() => asItem(structuredClone(x)),
		);
		spots.blocks((d) => ({
			_k: uniqueKey(d, `g-${x._k}`),
			type: C.MEDIA_GALLERY,
			items: [asItem(structuredClone(x))],
		}));
		spots.beside(() => asThumbnail(structuredClone(x)));
	},
	option(spots, x, open) {
		const sel = spots.all.find(
			(c) => c._k === open && c.type === C.STRING_SELECT,
		);
		if (sel)
			spots.into([sel], "options", LIMITS.options, () =>
				structuredClone(x),
			);
	},
	// into the open overflow menu's groups, while the menu has room
	menuItem(spots, x, open) {
		const menu = spots.all.find(
			(c) => c._k === open && c.type === C.OVERFLOW_MENU,
		);
		const groups = (menu?.groups ?? []) as Item[];
		const n = groups.flatMap((g) => g.components ?? []).length;
		if (n < LIMITS.menu)
			spots.into(groups, "components", LIMITS.menu, () =>
				structuredClone(x),
			);
	},
	// a collapsible's part: into any collapsible with room
	fold(spots, x) {
		spots.into(
			spots.all.filter((c) => c.type === C.COLLAPSIBLE),
			"items",
			LIMITS.folds,
			() => structuredClone(x),
		);
	},
	text(spots, x) {
		const { base, all } = spots;
		const p = x as Part;
		if (isModal(base) || isV2(base)) spots.blocks(() => structuredClone(p));
		if (!isV2(base)) return;
		spots.into(
			all.filter((c) => c.type === C.SECTION),
			"components",
			LIMITS.sectionTexts,
			() => structuredClone(p),
		);
		// left of a lone button or image: the two become a section
		for (const c of all) {
			const accessory = loneAccessory(c);
			if (!accessory) continue;
			spots.add((d) => {
				const at = find(d, c._k!)!;
				listOf(d, at.owner, at.field).splice(at.index, 1, {
					_k: uniqueKey(d, `s-${p._k}`),
					type: C.SECTION,
					components: [structuredClone(p)],
					accessory: accessory(),
				});
			});
		}
	},
	block(spots, x) {
		const p = x as Part;
		spots.blocks(
			() => structuredClone(p),
			(owner) => blockAllowed(spots.base, owner, p),
		);
	},
};

/**
 * A row of one button or a gallery of one image: what a text dropped left of it pairs
 * with as a section's accessory (a copy each call).
 */
function loneAccessory(c: Part): (() => Part) | undefined {
	if (isButtonRow(c) && c.components?.length === 1) {
		const button = c.components[0]!;
		return () => structuredClone(button);
	}
	if (c.type === C.MEDIA_GALLERY && c.items?.length === 1) {
		const image = c.items[0]!;
		return () => asThumbnail(structuredClone(image));
	}
	return undefined;
}

/** Every component of the document (not images or options). */
function allParts(d: Doc): Part[] {
	const out: Part[] = [];
	walk(d.components ?? [], (x) => {
		if ("type" in x) out.push(x);
	});
	return out;
}

/** The document with `x` moved (the dragged part, by key) out of it. */
export function without(
	d: Doc,
	key: string,
): { base: Doc; part: Keyed } | undefined {
	const base = structuredClone(d);
	const part = remove(base, key);
	return part ? { base, part } : undefined;
}
