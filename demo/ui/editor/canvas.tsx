// The components editor's canvas (demo/ui/editor/page.ts owns the document, the inspector and the
// history): the message or modal drawn as an SVG with dragology (npm:dragology), each part a
// piece of the demo's HTML (render.ts) in a foreignObject, laid out here from measured sizes.
// A drag offers every document the dragged part could be dropped into (model.ts,
// `dropSpots`); the part moves to the nearest, so it's always shown where it would land.
// The layout is a function of the document alone, so a drag that starts or hovers over the
// same spot always draws the same thing: nothing shifts when a drag starts, and nothing
// flickers between two spots. The palette is on the canvas too, so parts drag in from it.

import {
	DistanceLine,
	DraggableRenderer,
	getElementPositionCheap,
	Modifier,
	modifier,
	OverlayVis,
	translate,
	Vec2,
	type DragFrame,
	type DragInitContext,
	type Draggable,
	type DragSpecData,
	type DragStatus,
	type OpOverlayVisProps,
} from "dragology";
import type { JSX, PointerEvent } from "react";
import { createRoot } from "react-dom/client";
import {
	BOT_NAME,
	COMPONENT as C,
	FLAG,
	type ViewMessage,
} from "../../../sim/flow/view.ts";
import {
	dropSpots,
	find,
	isFold,
	isModal,
	kindOf,
	isSelect,
	isV2,
	without,
	type Doc,
	type Item,
	type Keyed,
	type MessageDoc,
	type ModalDoc,
	type Part,
} from "./model.ts";
import { escapeHtml, renderMarkdown } from "../markdown.ts";
import {
	avatarColor,
	renderEmbed,
	renderGalleryImage,
	renderLeaf,
	renderModalPart,
	type Entities,
	type RenderContext,
} from "../render.ts";

export type CanvasState = {
	doc: Doc;
	/** the selected part's key ("content", "title", "embeds-0": those parts; "" the whole) */
	sel: string | null;
	/** the string select whose options are showing */
	open: string | null;
	/** counts palette drops: a palette item's key is new each time */
	drops: number;
};

export type PaletteItem = {
	name: string;
	/** a new part with this key; none: a click runs `cmd` */
	make?: (key: string) => Keyed;
	cmd?: string;
};

export type CanvasHooks = {
	ctx: RenderContext;
	entities: Entities;
	message: (d: MessageDoc) => ViewMessage;
	palette: (s: CanvasState) => [string, PaletteItem[]][];
	/** a click on a part (its key, or "" for the message or modal) */
	click: (key: string) => void;
	/** a palette item clicked */
	add: (item: PaletteItem) => void;
	/** a drag started (the selection goes until it ends) */
	dragStart: () => void;
	/** a drag ended: the state it left (`dragged`: the part's key) */
	dropped: (s: CanvasState, dragged: string | null) => void;
};

// ---------------------------------------------------------------- sizes

const PALETTE_W = 150;
const MSG_X = PALETTE_W + 32;
const BODY_X = MSG_X + 72;
const BODY_W = 520;
const MODAL_W = 480;
const PAD = 3;
/** the message's own box reaches this far past its parts */
const FRAME_PAD = 6;

/** What one mounted canvas keeps between draws. */
type Canvas = {
	hooks: CanvasHooks;
	/** sizes of drawn html, by where, width and html */
	measureCache: Map<string, { w: number; h: number }>;
	/** the hidden element html is measured in */
	measurer: HTMLDivElement | undefined;
	/** images' own sizes, once they load (a gallery of one shows an image at its size) */
	imageSizes: Map<string, { w: number; h: number } | null>;
	/** draws the canvas again with its last state */
	redraw: () => void;
	/** a press that may become a click: what it would do, and where it started */
	press: { run: () => void; x: number; y: number; e: Event } | null;
	/** the key of the part being dragged (for `dropped`) */
	dragging: string | null;
	/** dragology's own picture of a drag: its drop spots and how far the pointer is from each */
	overlay: boolean;
};

/** The page's state as it starts. */
function createCanvas(hooks: CanvasHooks): Canvas {
	return {
		hooks,
		measureCache: new Map(),
		measurer: undefined,
		imageSizes: new Map(),
		redraw: () => {},
		press: null,
		dragging: null,
		overlay: false,
	};
}

/** The class of the box a part is drawn in: its font comes from where it is. */
type Where = "top" | "in-container" | "modal" | "palette";

/** The size of `html` drawn `width` wide (a block fills it; a button is as wide as it is). */
function measure(canvas: Canvas, html: string, width: number, where: Where) {
	const key = `${where}\u0000${width}\u0000${html}`;
	const hit = canvas.measureCache.get(key);
	if (hit) return hit;
	if (!canvas.measurer) {
		canvas.measurer = document.createElement("div");
		canvas.measurer.className = "ed-measure";
		document.body.append(canvas.measurer);
	}
	canvas.measurer.innerHTML = `<div class="ed-leaf ${where}" style="width:${width}px">${html}</div>`;
	const el = canvas.measurer.firstElementChild!.firstElementChild;
	const r = el?.getBoundingClientRect();
	const size = { w: Math.ceil(r?.width ?? 0), h: Math.ceil(r?.height ?? 0) };
	canvas.measureCache.set(key, size);
	return size;
}

function imageSize(
	canvas: Canvas,
	url: string,
): { w: number; h: number } | undefined {
	if (!canvas.imageSizes.has(url)) {
		canvas.imageSizes.set(url, null);
		const img = new Image();
		img.onload = () => {
			canvas.imageSizes.set(url, {
				w: img.naturalWidth,
				h: img.naturalHeight,
			});
			canvas.redraw();
		};
		img.src = url;
	}
	return canvas.imageSizes.get(url) ?? undefined;
}

// ---------------------------------------------------------------- layout

/** A box on the canvas: what is drawn in it, and the boxes inside it (placed relative to it). */
type Box = {
	id: string;
	x: number;
	y: number;
	w: number;
	h: number;
	html?: string;
	where?: Where;
	/** extra classes for the box's HTML */
	cls?: string;
	/** what a click selects (a key, "" the whole); undefined: nothing */
	click?: string;
	/** the palette item it shows (a click adds it, a drag brings it in) */
	item?: PaletteItem;
	/** can be dragged (by its own HTML, or its grip) */
	drag?: boolean;
	/** a handle beside it to drag it by (rows, sections, galleries) */
	grip?: boolean;
	/** drawn above the rest */
	top?: boolean;
	/** drawn under the rest (the message or modal around the parts) */
	bottom?: boolean;
	kids: Box[];
};

function leaf(
	canvas: Canvas,
	id: string,
	html: string,
	width: number,
	where: Where,
	more: Partial<Box> = {},
): Box {
	const { w, h } = measure(canvas, html, width, where);
	return { id, x: 0, y: 0, w, h, html, where, kids: [], ...more };
}

type Ctx = {
	s: CanvasState;
	hooks: CanvasHooks;
	m: ViewMessage;
};

const id = (x: Keyed) => x._k!;

function textBox(
	canvas: Canvas,
	c: Part,
	width: number,
	where: Where,
	cx: Ctx,
): Box {
	return {
		...leaf(canvas, id(c), renderLeaf(c, cx.m, cx.hooks.ctx), width, where),
		w: width,
		click: id(c),
		drag: true,
	};
}

/** A button, or an overflow menu (with its items under it while it's open). */
function buttonBox(canvas: Canvas, c: Part, where: Where, cx: Ctx): Box {
	const b = leaf(
		canvas,
		id(c),
		renderLeaf(c, cx.m, cx.hooks.ctx),
		BODY_W,
		where,
		{
			click: id(c),
			drag: true,
		},
	);
	if (c.type === C.OVERFLOW_MENU && cx.s.open === id(c))
		b.kids.push(menuDropdown(canvas, c, b.w, b.h, cx));
	return b;
}

/** How wide an open overflow menu is drawn. */
const MENU_W = 240;

/**
 * An open overflow menu's groups, under its ⋯ (right-aligned, as Discord opens it): each
 * group's label (clicked to edit it), then its items, each dragged on its own.
 */
function menuDropdown(
	canvas: Canvas,
	menu: Part,
	w: number,
	top: number,
	cx: Ctx,
): Box {
	const kids: Box[] = [];
	const inner = MENU_W - 8;
	let y = 4;
	for (const g of (menu.groups ?? []) as Item[]) {
		const head = leaf(
			canvas,
			id(g),
			`<div class="ed-menu-group${g.label ? "" : " unlabeled"}">${escapeHtml(g.label || "Group")}</div>`,
			inner,
			"top",
			{ x: 4, y, w: inner, click: id(g) },
		);
		kids.push(head);
		y += head.h;
		for (const o of g.components ?? []) {
			const html = `<div class="ed-option${o.style === 2 ? " ed-danger" : ""}">${o.emoji?.name ? `<span>${escapeHtml(o.emoji.name)}</span>` : ""}<div><div class="ed-option-label">${escapeHtml(o.label ?? "")}${o.url ? " ↗" : ""}</div>${o.description ? `<div class="ed-option-desc">${escapeHtml(o.description)}</div>` : ""}</div></div>`;
			const b = leaf(canvas, id(o), html, inner, "top", {
				x: 4,
				y,
				w: inner,
				click: id(o),
				drag: true,
			});
			kids.push(b);
			y += b.h + 2;
		}
		y += 4;
	}
	return {
		id: `${id(menu)}-menu`,
		x: w - MENU_W,
		y: top + 4,
		w: MENU_W,
		h: y,
		html: '<div class="ed-menu"></div>',
		where: "top",
		kids,
		top: true,
	};
}

/**
 * A collapsible: each part's label (and description) with what it holds under it, always
 * shown (the chevron says whether Discord shows it open). A part is dragged by its label.
 */
function collapsibleBox(
	canvas: Canvas,
	c: Part,
	width: number,
	where: Where,
	cx: Ctx,
): Box {
	const kids: Box[] = [];
	let y = 0;
	for (const it of (c.items ?? []) as Item[]) {
		const head =
			`<div class="ed-fold-head"><span class="collapsible-head"><span class="collapsible-label">${escapeHtml(it.label || "Part")}</span>` +
			`${it.description ? `<span class="collapsible-description">${escapeHtml(it.description)}</span>` : ""}</span>` +
			`<span class="chevron">${it.expanded ? "▾" : "▸"}</span></div>`;
		const headH = measure(canvas, head, width, where).h;
		const body = blockList(
			canvas,
			it.components ?? [],
			width - 24,
			where,
			cx,
			it as Part,
		);
		const h = headH + body.h + 12;
		kids.push({
			id: id(it),
			x: 0,
			y,
			w: width,
			h,
			html: `<div class="ed-fold">${head}</div>`,
			where,
			click: id(it),
			drag: true,
			kids: body.boxes.map((b) => ({
				...b,
				x: b.x + 12,
				y: b.y + headH,
			})),
		});
		y += h;
	}
	return {
		id: id(c),
		x: 0,
		y: 0,
		w: width,
		h: Math.max(y, 1),
		html: '<div class="collapsible ed-collapsible"></div>',
		where,
		click: id(c),
		drag: true,
		grip: true,
		kids,
	};
}

/** A row: its buttons left to right (wrapping), or its select. */
function rowBox(
	canvas: Canvas,
	c: Part,
	width: number,
	where: Where,
	cx: Ctx,
): Box {
	const items = c.components ?? [];
	const sel = items.find((x) => isSelect(x));
	if (sel) {
		const w = Math.min(400, width);
		// the row is its select: one box, dragged and drawn as the select (a box of the select's
		// own inside the row's would be a layer of its own, which dragology doesn't drag the row by)
		const s = leaf(
			canvas,
			id(c),
			renderLeaf(sel, cx.m, cx.hooks.ctx),
			w,
			where,
			{
				click: id(sel),
				w,
				drag: true,
			},
		);
		if (cx.s.open === id(sel) && sel.type === C.STRING_SELECT)
			s.kids.push(dropdown(canvas, sel, w, s.h, cx));
		return s;
	}
	const kids: Box[] = [];
	let x = 0;
	let y = 0;
	let line = 0;
	for (const b of items) {
		const box = buttonBox(canvas, b, where, cx);
		if (x > 0 && x + box.w > width) {
			x = 0;
			y += line + 8;
			line = 0;
		}
		kids.push({ ...box, x, y });
		x += box.w + 8;
		line = Math.max(line, box.h);
	}
	return {
		id: id(c),
		x: 0,
		y: 0,
		w: width,
		h: y + line,
		kids,
		drag: true,
		grip: true,
		click: id(c),
	};
}

/** A select's options, under it: each one dragged on its own. */
function dropdown(
	canvas: Canvas,
	sel: Part,
	w: number,
	top: number,
	cx: Ctx,
): Box {
	const kids: Box[] = [];
	let y = 4;
	for (const o of (sel.options ?? []) as Item[]) {
		const html = `<div class="ed-option">${o.emoji?.name ? `<span>${escapeHtml(o.emoji.name)}</span>` : ""}<div><div class="ed-option-label">${escapeHtml(o.label ?? "")}</div>${o.description ? `<div class="ed-option-desc">${escapeHtml(o.description)}</div>` : ""}</div></div>`;
		const b = leaf(canvas, id(o), html, w - 8, "top", {
			x: 4,
			y,
			w: w - 8,
			click: id(o),
			drag: true,
		});
		kids.push(b);
		y += b.h + 2;
	}
	if (!kids.length) {
		kids.push(
			leaf(
				canvas,
				`${id(sel)}-none`,
				'<div class="ed-option-empty">No options: drag one in from the palette</div>',
				w - 8,
				"top",
				{ x: 4, y, w: w - 8 },
			),
		);
		y += kids[0]!.h + 2;
	}
	return {
		id: `${id(sel)}-menu`,
		x: 0,
		y: top + 4,
		w,
		h: y + 2,
		html: '<div class="ed-menu"></div>',
		where: "top",
		kids,
		top: true,
	};
}

/** Where a gallery's images go (Discord's mosaic, as style.css draws it). */
function mosaic(canvas: Canvas, items: Item[], width: number) {
	const W = Math.min(width, 600);
	const n = items.length;
	const r: { x: number; y: number; w: number; h: number }[] = [];
	if (n === 1) {
		const size = imageSize(canvas, items[0]!.media?.url ?? "");
		let w = Math.min(W, 400);
		let h = w * 0.75;
		if (size && size.w && size.h) {
			const k = Math.min(1, W / size.w, 350 / size.h);
			w = size.w * k;
			h = size.h * k;
		}
		r.push({ x: 0, y: 0, w, h });
		return { rects: r, w, h };
	}
	if (n === 2) {
		const w = (W - 4) / 2;
		for (let i = 0; i < 2; i++) r.push({ x: i * (w + 4), y: 0, w, h: 280 });
		return { rects: r, w: W, h: 280 };
	}
	if (n === 3) {
		const big = ((W - 4) * 2) / 3;
		const small = W - 4 - big;
		const h = (350 - 4) / 2;
		r.push({ x: 0, y: 0, w: big, h: 350 });
		r.push({ x: big + 4, y: 0, w: small, h });
		r.push({ x: big + 4, y: h + 4, w: small, h });
		return { rects: r, w: W, h: 350 };
	}
	if (n === 4) {
		const w = (W - 4) / 2;
		for (let i = 0; i < 4; i++)
			r.push({
				x: (i % 2) * (w + 4),
				y: Math.floor(i / 2) * 177,
				w,
				h: 173,
			});
		return { rects: r, w: W, h: 173 * 2 + 4 };
	}
	const first = n % 3 === 0 ? 3 : n % 3;
	const rows = [first];
	for (let i = first; i < n; i += 3) rows.push(3);
	let y = 0;
	for (const k of rows) {
		const w = (W - 4 * (k - 1)) / k;
		const h = k === 3 ? w : 280;
		for (let i = 0; i < k; i++) r.push({ x: i * (w + 4), y, w, h });
		y += h + 4;
	}
	return { rects: r, w: W, h: y - 4 };
}

function galleryBox(canvas: Canvas, c: Part, width: number): Box {
	const items = (c.items ?? []) as Item[];
	const { rects, w, h } = mosaic(canvas, items, width);
	return {
		id: id(c),
		x: 0,
		y: 0,
		w,
		h,
		drag: true,
		grip: true,
		click: id(c),
		kids: items.map((it, i) => ({
			id: id(it),
			...rects[i]!,
			html: renderGalleryImage(it as Required<Item>),
			where: "top",
			cls: "ed-image",
			click: id(it),
			drag: true,
			kids: [],
		})),
	};
}

/** A section's accessory: a thumbnail, or a button. */
function accessoryBox(canvas: Canvas, acc: Part, where: Where, cx: Ctx): Box {
	if (acc.type !== C.THUMBNAIL) return buttonBox(canvas, acc, where, cx);
	return {
		id: id(acc),
		x: 0,
		y: 0,
		w: 85,
		h: 85,
		html: renderLeaf(acc, cx.m, cx.hooks.ctx),
		where,
		click: id(acc),
		drag: true,
		kids: [],
	};
}

function sectionBox(
	canvas: Canvas,
	c: Part,
	width: number,
	where: Where,
	cx: Ctx,
): Box {
	const acc = c.accessory;
	const thumb = acc?.type === C.THUMBNAIL;
	const side = acc && accessoryBox(canvas, acc, where, cx);
	const textW = width - (side ? side.w + 12 : 0);
	const texts: Box[] = [];
	let y = 0;
	for (const t of c.components ?? []) {
		const b = textBox(canvas, t, textW, where, cx);
		texts.push({ ...b, y });
		y += b.h + 4;
	}
	const textsH = Math.max(0, y - 4);
	const h = Math.max(textsH, side?.h ?? 0);
	// a button is centred beside the texts; a thumbnail sits at the top
	const dy = thumb ? 0 : (h - textsH) / 2;
	for (const t of texts) t.y += dy;
	const kids = [...texts];
	if (side)
		kids.push({
			...side,
			x: width - side.w,
			y: thumb ? 0 : (h - side.h) / 2,
		});
	return {
		id: id(c),
		x: 0,
		y: 0,
		w: width,
		h,
		kids,
		drag: true,
		grip: true,
		click: id(c),
	};
}

function containerBox(canvas: Canvas, c: Part, width: number, cx: Ctx): Box {
	const inner = blockList(
		canvas,
		c.components ?? [],
		width - 32,
		"in-container",
		cx,
		c,
	);
	const h = inner.h + 32;
	const accent =
		c.accent_color == null
			? ""
			: ` accent" style="--accent:#${c.accent_color.toString(16).padStart(6, "0")}`;
	return {
		id: id(c),
		x: 0,
		y: 0,
		w: width,
		h,
		html: `<div class="container ed-container${accent}"></div>`,
		where: "top",
		click: id(c),
		drag: true,
		kids: inner.boxes.map((b) => ({ ...b, x: b.x + 16, y: b.y + 16 })),
	};
}

function blockBox(
	canvas: Canvas,
	c: Part,
	width: number,
	where: Where,
	cx: Ctx,
): Box {
	switch (c.type) {
		case C.TEXT_DISPLAY:
			return textBox(canvas, c, width, where, cx);
		case C.ROW:
			return rowBox(canvas, c, width, where, cx);
		case C.SECTION:
			return sectionBox(canvas, c, width, where, cx);
		case C.MEDIA_GALLERY:
			return galleryBox(canvas, c, width);
		case C.CONTAINER:
			return containerBox(canvas, c, width, cx);
		case C.COLLAPSIBLE:
			return collapsibleBox(canvas, c, width, where, cx);
		case C.SEPARATOR: {
			const large = c.spacing === 2;
			return {
				id: id(c),
				x: 0,
				y: 0,
				w: width,
				h: large ? 17 : 1,
				html: `<div class="ed-separator${c.divider === false ? "" : " divider"}"></div>`,
				where,
				click: id(c),
				drag: true,
				kids: [],
			};
		}
		case C.LABEL:
			return {
				...leaf(
					canvas,
					id(c),
					renderModalPart(c, cx.hooks.entities, cx.hooks.ctx),
					width,
					"modal",
				),
				w: width,
				click: id(c),
				drag: true,
			};
		default:
			return {
				...leaf(
					canvas,
					id(c),
					renderLeaf(c, cx.m, cx.hooks.ctx),
					width,
					where,
				),
				w: width,
				click: id(c),
				drag: true,
			};
	}
}

/** The space between blocks: a modal's fields, a layout's blocks, or a message's rows. */
function blockGap(where: Where, doc: Doc): number {
	if (where === "modal") return 16;
	return isV2(doc) ? 8 : 6;
}

/** A list of blocks, top to bottom (an empty one: a place to drop into). */
function blockList(
	canvas: Canvas,
	list: Part[],
	width: number,
	where: Where,
	cx: Ctx,
	owner?: Part,
): { boxes: Box[]; h: number } {
	const gap = blockGap(where, cx.s.doc);
	if (!list.length) {
		const b = leaf(
			canvas,
			`${owner?._k ?? "doc"}-empty`,
			'<div class="ed-empty">Drag parts here</div>',
			width,
			where,
			{ w: width, click: owner?._k ?? "" },
		);
		return { boxes: [b], h: b.h };
	}
	const boxes: Box[] = [];
	let y = 0;
	for (const c of list) {
		const b = blockBox(canvas, c, width, where, cx);
		boxes.push({ ...b, y });
		y += b.h + gap;
	}
	return { boxes, h: y - gap };
}

function messageBoxes(
	canvas: Canvas,
	d: MessageDoc,
	cx: Ctx,
): { boxes: Box[]; h: number } {
	const name = BOT_NAME;
	const ephemeral = ((d.flags ?? 0) & FLAG.EPHEMERAL) !== 0;
	const boxes: Box[] = [];
	let y = 24;
	if (!isV2(d)) {
		if (d.content) {
			const b = leaf(
				canvas,
				"content",
				`<div class="content">${renderMarkdown(d.content, cx.hooks.ctx)}</div>`,
				BODY_W,
				"top",
				{ x: BODY_X, y, w: BODY_W, click: "content" },
			);
			boxes.push(b);
			y += b.h + 4;
		}
		(d.embeds ?? []).forEach((e, i) => {
			const b = leaf(
				canvas,
				`embeds-${i}`,
				renderEmbed(e, cx.hooks.ctx),
				BODY_W,
				"top",
				{ x: BODY_X, y, click: `embeds-${i}` },
			);
			boxes.push(b);
			y += b.h + 4;
		});
	}
	const list = blockList(canvas, d.components ?? [], BODY_W, "top", cx);
	for (const b of list.boxes)
		boxes.push({ ...b, x: b.x + BODY_X, y: b.y + y });
	y += list.h;
	const note = ephemeral
		? `<div class="ephemeral-note" style="position:absolute;left:${BODY_X - MSG_X}px;top:${y + FRAME_PAD + 4}px">👁 Only you can see this • <a>Dismiss message</a></div>`
		: "";
	if (ephemeral) y += 24;
	// the message itself, under its parts: what a click anywhere else on it selects
	const frame: Box = {
		id: "frame-msg",
		x: MSG_X,
		y: -FRAME_PAD,
		w: BODY_X + BODY_W - MSG_X + 16,
		h: y + 2 * FRAME_PAD,
		html: `<div class="msg ed-msg-frame${ephemeral ? " ephemeral" : ""}"><div class="avatar" style="background:${avatarColor(name)};position:absolute;left:16px;top:${FRAME_PAD + 2}px;margin:0">${escapeHtml(name.slice(0, 1).toUpperCase())}</div><div class="msg-head" style="position:absolute;left:${BODY_X - MSG_X}px;top:${FRAME_PAD}px"><span class="author bot">${escapeHtml(name)}</span><span class="app-tag">APP</span><span class="time">Today</span></div>${note}</div>`,
		where: "top",
		click: "",
		bottom: true,
		kids: [],
	};
	return { boxes: [frame, ...boxes], h: y };
}

function modalBoxes(
	canvas: Canvas,
	d: ModalDoc,
	cx: Ctx,
): { boxes: Box[]; h: number } {
	const x = MSG_X;
	const head = leaf(
		canvas,
		"title",
		`<div class="modal-title">${escapeHtml(d.title)}</div>`,
		MODAL_W - 32,
		"modal",
		{ click: "title" },
	);
	const list = blockList(canvas, d.components, MODAL_W - 32, "modal", cx);
	const fieldsY = 16 + head.h + 16;
	const h = fieldsY + list.h + 16 + 68;
	return {
		boxes: [
			{
				id: "frame-modal",
				x,
				y: 0,
				w: MODAL_W,
				h,
				html: '<div class="modal ed-modal-frame"><div class="modal-foot"><button type="button" class="btn btn-plain">Cancel</button><button type="button" class="btn btn-primary">Submit</button></div></div>',
				where: "modal",
				click: "",
				kids: [
					{ ...head, x: 16, y: 16 },
					...list.boxes.map((b) => ({
						...b,
						x: b.x + 16,
						y: b.y + fieldsY,
					})),
				],
			},
		],
		h,
	};
}

function paletteBoxes(canvas: Canvas, cx: Ctx): { boxes: Box[]; h: number } {
	const boxes: Box[] = [];
	let y = 0;
	let n = 0;
	for (const [title, items] of cx.hooks.palette(cx.s)) {
		const t = leaf(
			canvas,
			`pal-title-${n}`,
			`<h3 class="pal-title">${escapeHtml(title)}</h3>`,
			PALETTE_W,
			"palette",
			{ y, w: PALETTE_W },
		);
		boxes.push(t);
		y += t.h + 6;
		for (const item of items) {
			const key = `p${PAGE}${cx.s.drops}x${n}`;
			n += 1;
			const b = leaf(
				canvas,
				key,
				`<div class="pal-item${item.make ? "" : " pal-cmd"}">${escapeHtml(item.name)}</div>`,
				PALETTE_W,
				"palette",
				{ y, w: PALETTE_W, item, drag: !!item.make },
			);
			boxes.push(b);
			y += b.h + 6;
		}
		y += 10;
	}
	return { boxes, h: y };
}

/**
 * Marks this page load's palette keys: a part dropped from the palette keeps its key, and the
 * next load's palette counts from 0 again, so its keys mustn't match the saved document's.
 */
const PAGE = Math.random().toString(36).slice(2, 7);

/** Everything on the canvas, and its height. */
function layout(canvas: Canvas, s: CanvasState) {
	const { hooks } = canvas;
	const cx: Ctx = {
		s,
		hooks,
		m: hooks.message(isModal(s.doc) ? {} : s.doc),
	};
	const pal = paletteBoxes(canvas, cx);
	const main = isModal(s.doc)
		? modalBoxes(canvas, s.doc, cx)
		: messageBoxes(canvas, s.doc, cx);
	return {
		boxes: [...pal.boxes, ...main.boxes],
		h: Math.max(pal.h, main.h) + 24,
	};
}

/** Finds a palette item's part by its box's key. */
function paletteItems(boxes: Box[]): Map<string, PaletteItem> {
	return new Map(boxes.filter((b) => b.item).map((b) => [b.id, b.item!]));
}

// ---------------------------------------------------------------- drawing

/** Pixels a press may move and still be a click (dragology's drag threshold). */
const CLICK_SLOP = 4;

/**
 * A click is a press and a release close together, seen here rather than as a DOM click: the
 * canvas redraws between the two, and a click needs both on the same element.
 */
function pressed(
	canvas: Canvas,
	e: PointerEvent,
	run: (() => void) | undefined,
) {
	// the innermost part pressed wins (a button, not the row around it)
	if (!run || e.button !== 0 || canvas.press?.e === e.nativeEvent) return;
	canvas.press = { run, x: e.clientX, y: e.clientY, e: e.nativeEvent };
}

/** A part's HTML: a click selects it (the page's own buttons and links do nothing here). */
function Html(props: {
	html: string;
	where: Where;
	cls?: string;
	w: number;
	h: number;
	selected: boolean;
	/** pressing it does something (it shows as clickable) */
	clickable: boolean;
	onPointerDown: (e: PointerEvent) => void;
}) {
	return (
		<div
			className={`ed-leaf ${props.where}${props.cls ? ` ${props.cls}` : ""}${props.selected ? " sel" : ""}${props.clickable ? " clickable" : ""}`}
			style={{ width: props.w, height: props.h }}
			onPointerDown={props.onPointerDown}
			onClick={(e) => e.preventDefault()}
			dangerouslySetInnerHTML={{ __html: props.html }}
		/>
	);
}

function Grip(props: {
	onPointerDown: (e: PointerEvent) => void;
	selected: boolean;
}) {
	return (
		<div
			className={`ed-grip${props.selected ? " sel" : ""}`}
			title="Drag to move it; click to select it"
			onPointerDown={props.onPointerDown}
		>
			⋮⋮
		</div>
	);
}

// ---------------------------------------------------------------- drop lines

/**
 * Measures a drop spot as a line, not a point: the width of the part where it would land, at
 * the height the pointer's grab point would be. Moving along a spot doesn't move away from it,
 * so the spot nearest the pointer is the one whose line it's over (as `d.vary` along a track
 * does in dragology's demos, with none of the solving).
 */
class AlongLine extends Modifier<CanvasState> {
	readonly name = "alongLine";
	/** the line's ends, once known (the spot doesn't move) */
	line: [Vec2, Vec2] | null = null;
	near: Vec2 | null = null;

	constructor(
		ctx: DragInitContext<CanvasState>,
		inner: DragSpecData<CanvasState>,
		readonly state: CanvasState,
		/** the slot's left and right, on the canvas */
		readonly span: [number, number],
	) {
		super(ctx, inner);
	}

	frame(frame: DragFrame) {
		const r = this.inner.run(frame);
		if (!this.line) {
			const at =
				r.grabPos ?? getElementPositionCheap(this.ctx, this.state);
			if (!at) return r;
			this.line = [Vec2(this.span[0], at.y), Vec2(this.span[1], at.y)];
		}
		const [a, b] = this.line;
		const p = frame.pointer;
		this.near = Vec2(Math.min(b.x, Math.max(a.x, p.x)), a.y);
		return { ...r, gap: p.dist(this.near) };
	}

	overlayVis(props: OpOverlayVisProps) {
		const p = this.lastFrame?.pointer;
		return (
			<g opacity={props.opacity}>
				{this.line && (
					<line
						{...this.line[0].xy1()}
						{...this.line[1].xy2()}
						stroke="magenta"
						strokeWidth={2}
					/>
				)}
				{p && this.near && (
					<DistanceLine
						from={p}
						to={this.near}
						distance={p.dist(this.near)}
					/>
				)}
				<OverlayVis op={this.inner.op} active={props.active} />
			</g>
		);
	}
}
const alongLine = modifier(AlongLine);

/** A box's place on the canvas (boxes are placed within their parent's). */
function boxAt(
	boxes: Box[],
	key: string,
	x = 0,
	y = 0,
): { x: number; y: number; w: number; h: number } | undefined {
	for (const b of boxes) {
		if (b.id === key) return { x: x + b.x, y: y + b.y, w: b.w, h: b.h };
		const k = boxAt(b.kids, key, x + b.x, y + b.y);
		if (k) return k;
	}
	return undefined;
}

/** How much of a list's right end makes a section when a button or image is dropped there. */
const ACCESSORY_ZONE = 160;

/**
 * How wide a drop slot is, from the slot, not from what's dragged: a button among buttons (or an
 * image among images) is as wide as itself, the last one reaching the end of its list; anything
 * else makes or moves a block, so its slot is the width of the list the block is in, less the
 * right end where a button or image makes a section.
 */
function slotSpan(
	canvas: Canvas,
	st: CanvasState,
	key: string,
): [number, number] {
	const { boxes } = layout(canvas, st);
	const doc = st.doc;
	const self = boxAt(boxes, key);
	const at = find(doc, key);
	if (!self || !at) return [0, 0];
	const holder = holderOf(doc, at.owner);
	const list = listSpan(doc, holder ? boxAt(boxes, holder._k!) : undefined);
	const o = at.owner;
	const items = o?.type === C.MEDIA_GALLERY ? o.items : o?.components;
	const among =
		!!o &&
		(o.type === C.ROW || o.type === C.MEDIA_GALLERY) &&
		(items?.length ?? 0) > 1;
	if (selfWide(doc, o)) return [self.x, self.x + self.w];
	// a button or image can also go beside a text, as a section's accessory: its slot is the
	// right end of the list, and the other block slots stop short of it, so dragging right
	// (not up or down) is what makes a section
	const zone = list[1] - ACCESSORY_ZONE;
	if (at.field === "accessory") return [zone, list[1]];
	const kind = kindOf(at.part);
	const besideText =
		!isModal(doc) && isV2(doc) && (kind === "button" || kind === "image");
	if (!among) return besideText ? [list[0], zone] : list;
	const last = at.index === (items?.length ?? 0) - 1;
	return [self.x, last ? list[1] : self.x + self.w];
}

/**
 * What holds the list a block is in: a container or a collapsible's part (null: the message's
 * or modal's own list).
 */
function holderOf(doc: Doc, owner: Part | null): Part | null {
	let holder = owner;
	while (holder && holder.type !== C.CONTAINER && !isFold(doc, holder))
		holder = find(doc, holder._k!)?.owner ?? null;
	return holder;
}

/** Whether what `o` holds is as wide as itself: a select's option, a menu's item, a collapsible's part. */
function selfWide(doc: Doc, o: Part | null): boolean {
	return (
		o?.type === C.STRING_SELECT ||
		o?.type === C.COLLAPSIBLE ||
		(!!o && !("type" in o) && !isFold(doc, o))
	);
}

/** The x span of the list a block is in: its container's, or the message's or modal's own. */
function listSpan(
	doc: Doc,
	container: { x: number; w: number } | undefined,
): [number, number] {
	if (container) return [container.x + 16, container.x + container.w - 16];
	if (isModal(doc)) return [MSG_X + 16, MSG_X + MODAL_W - 16];
	return [BODY_X, BODY_X + BODY_W];
}

/** A box's drawing order: the dragged one on top, then `top`, and `bottom` under the rest. */
function zIndexOf(
	b: Box,
	draggedId: string | null | undefined,
): string | false {
	if (draggedId === b.id) return "/2";
	if (b.top) return "/1";
	if (b.bottom) return "/-1";
	return false;
}

/** What pressing a box does: a palette item adds itself, a part selects itself. */
function clickOf(b: Box, on: CanvasHooks): (() => void) | undefined {
	if (b.item) {
		const item = b.item;
		return () => on.add(item);
	}
	if (b.click !== undefined) {
		const key = b.click;
		return () => on.click(key);
	}
	return undefined;
}

const noop = () => {};

/** The canvas's drag behaviour, as dragology asks for it with each state. */
function draggableOf(canvas: Canvas): Draggable<CanvasState> {
	return ({ state, d, draggedId }) => {
		const { boxes } = layout(canvas, state);
		const items = paletteItems(boxes);

		/** Where `key` (a part, or a palette item's key) can go. */
		const spec = (key: string) => {
			canvas.dragging = key;
			const item = items.get(key);
			let base: Doc;
			let part: Keyed;
			let next = state;
			if (item?.make) {
				base = state.doc;
				part = item.make(key);
				next = { ...state, drops: state.drops + 1 };
			} else {
				const w = without(state.doc, key);
				if (!w) return d.fixed(state);
				base = w.base;
				part = w.part;
			}
			// nothing is selected while dragging; the drop selects what was dragged (`dropped`)
			const spots = dropSpots(base, part, state.open).map((doc) => ({
				...next,
				doc,
				sel: null,
			}));
			// dropped where it was: the document as it is (a palette item goes back)
			const here = { ...state, sel: null };
			const stay = d.fixed(here);
			if (!spots.length) return stay;
			const states = item ? spots : [here, ...spots];
			const line = (st: CanvasState) =>
				d.fixed(st).with(alongLine(st, slotSpan(canvas, st, key)));
			return d.closest(states.map(line)).whenFar(stay);
		};

		const draw = (b: Box): JSX.Element => (
			<g
				id={b.id}
				transform={translate(b.x, b.y)}
				dragologyZIndex={zIndexOf(b, draggedId)}
				// dragology waits for the drag threshold only where something has an onClick (else a
				// press starts a drag at once); clicks themselves are seen by `pressed`
				onClick={b.drag ? noop : undefined}
				// a little faint while it's held
				opacity={draggedId === b.id ? 0.75 : 1}
				dragologyOnDrag={b.drag ? () => spec(b.id) : undefined}
			>
				{b.html !== undefined && (
					<foreignObject
						dragologyKey="html"
						x={-PAD}
						y={-PAD}
						width={b.w + 2 * PAD}
						height={b.h + 2 * PAD}
					>
						<Html
							html={b.html}
							where={b.where ?? "top"}
							cls={b.cls}
							w={b.w}
							h={b.h}
							selected={
								state.sel === b.click && b.click !== undefined
							}
							clickable={clickOf(b, canvas.hooks) !== undefined}
							onPointerDown={(e) =>
								pressed(canvas, e, clickOf(b, canvas.hooks))
							}
						/>
					</foreignObject>
				)}
				{b.grip && (
					<foreignObject
						dragologyKey="grip"
						x={-26}
						y={Math.max(0, b.h / 2 - 12)}
						width={20}
						height={24}
					>
						<Grip
							selected={state.sel === b.id}
							onPointerDown={(e) =>
								pressed(canvas, e, () =>
									canvas.hooks.click(b.id),
								)
							}
						/>
					</foreignObject>
				)}
				{b.html === undefined && state.sel === b.id && (
					<rect
						dragologyKey="sel"
						x={-4}
						y={-4}
						width={b.w + 8}
						height={b.h + 8}
						rx={6}
						fill="none"
						className="ed-sel-outline"
					/>
				)}
				{b.kids.map(draw)}
			</g>
		);

		return <g>{boxes.map(draw)}</g>;
	};
}

/** A mounted canvas: draws it for a state, and turns dragology's drop-spot picture on or off. */
export type MountedCanvas = {
	render: (s: CanvasState) => void;
	showDropSpots: (on: boolean) => void;
};

/** Draws the canvas in `el`, with `hooks` for what it can't do itself. */
export function mountCanvas(
	el: HTMLElement,
	hooks: CanvasHooks,
): MountedCanvas {
	const canvas = createCanvas(hooks);
	listenForPresses(canvas);
	const drag = draggableOf(canvas);
	const root = createRoot(el);
	let last: CanvasState | undefined;
	let shown: string | null = null;
	const status = (st: DragStatus<CanvasState>) => {
		el.classList.toggle("ed-dragging", st.type === "dragging");
		if (st.type !== "dragging") {
			shown = null;
			return;
		}
		const key = st.behaviorCtx.draggedId;
		if (!key || shown === key) return;
		shown = key;
		canvas.hooks.dragStart();
	};

	const render = (s: CanvasState) => {
		last = s;
		const { h: height } = layout(canvas, s);
		const width = Math.max(BODY_X + BODY_W, MSG_X + MODAL_W) + 24;
		root.render(
			<DraggableRenderer
				draggable={drag}
				state={s}
				width={width}
				height={height + 240}
				dragThreshold={CLICK_SLOP}
				showDebugOverlay={canvas.overlay}
				onDragStatus={status}
				onDropState={(next) => {
					const key = canvas.dragging;
					canvas.dragging = null;
					canvas.hooks.dropped(next, key);
				}}
			/>,
		);
	};
	canvas.redraw = () => {
		if (last) render(last);
	};
	return {
		render,
		showDropSpots: (on) => {
			canvas.overlay = on;
			canvas.redraw();
		},
	};
}

/** Makes a press and a release close together on the canvas a click (`pressed`). */
function listenForPresses(canvas: Canvas): void {
	document.addEventListener(
		"pointerup",
		(e) => {
			const p = canvas.press;
			canvas.press = null;
			if (
				!p ||
				Math.hypot(e.clientX - p.x, e.clientY - p.y) >= CLICK_SLOP
			)
				return;
			p.run();
			// the DOM click that follows was handled here (the page's own click would clear the selection)
			const eat = (c: Event) => c.stopPropagation();
			document.addEventListener("click", eat, {
				capture: true,
				once: true,
			});
			setTimeout(() => document.removeEventListener("click", eat, true));
		},
		true,
	);
	document.addEventListener(
		"pointercancel",
		() => (canvas.press = null),
		true,
	);
}
