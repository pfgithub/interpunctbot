// The components editor's canvas (demo/ui/editor.ts owns the document, the inspector and the
// history): the message or modal drawn as an SVG with dragology (npm:dragology), each part a
// piece of the demo's HTML (render.ts) in a foreignObject, laid out here from measured sizes.
// A drag offers every document the dragged part could be dropped into (editor-model.ts,
// `dropSpots`); the part moves to the nearest, and a ghost of it follows the pointer.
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
import { COMPONENT as C, FLAG, type ViewMessage } from "../flow/view.ts";
import {
	dropSpots,
	find,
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
} from "./editor-model.ts";
import { escapeHtml, renderMarkdown } from "./markdown.ts";
import {
	avatarColor,
	renderEmbed,
	renderGalleryImage,
	renderLeaf,
	renderModalPart,
	type Entities,
	type RenderContext,
} from "./render.ts";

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

/** The class of the box a part is drawn in: its font comes from where it is. */
type Where = "top" | "in-container" | "modal" | "palette";

const measureCache = new Map<string, { w: number; h: number }>();
let measurer: HTMLDivElement | undefined;

/** The size of `html` drawn `width` wide (a block fills it; a button is as wide as it is). */
function measure(html: string, width: number, where: Where) {
	const key = `${where}\u0000${width}\u0000${html}`;
	const hit = measureCache.get(key);
	if (hit) return hit;
	if (!measurer) {
		measurer = document.createElement("div");
		measurer.className = "ed-measure";
		document.body.append(measurer);
	}
	measurer.innerHTML = `<div class="ed-leaf ${where}" style="width:${width}px">${html}</div>`;
	const el = measurer.firstElementChild!.firstElementChild;
	const r = el?.getBoundingClientRect();
	const size = { w: Math.ceil(r?.width ?? 0), h: Math.ceil(r?.height ?? 0) };
	measureCache.set(key, size);
	return size;
}

/** Images' own sizes, once they load (a gallery of one shows an image at its size). */
const imageSizes = new Map<string, { w: number; h: number } | null>();
let redraw = () => {};

function imageSize(url: string): { w: number; h: number } | undefined {
	if (!imageSizes.has(url)) {
		imageSizes.set(url, null);
		const img = new Image();
		img.onload = () => {
			imageSizes.set(url, { w: img.naturalWidth, h: img.naturalHeight });
			redraw();
		};
		img.src = url;
	}
	return imageSizes.get(url) ?? undefined;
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
	/** a palette item's index in `palette` */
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
	id: string,
	html: string,
	width: number,
	where: Where,
	more: Partial<Box> = {},
): Box {
	const { w, h } = measure(html, width, where);
	return { id, x: 0, y: 0, w, h, html, where, kids: [], ...more };
}

type Ctx = {
	s: CanvasState;
	hooks: CanvasHooks;
	m: ViewMessage;
};

const id = (x: Keyed) => x._k!;

function textBox(c: Part, width: number, where: Where, cx: Ctx): Box {
	return {
		...leaf(id(c), renderLeaf(c, cx.m, cx.hooks.ctx), width, where),
		w: width,
		click: id(c),
		drag: true,
	};
}

function buttonBox(c: Part, where: Where, cx: Ctx): Box {
	return leaf(id(c), renderLeaf(c, cx.m, cx.hooks.ctx), BODY_W, where, {
		click: id(c),
		drag: true,
	});
}

/** A row: its buttons left to right (wrapping), or its select. */
function rowBox(c: Part, width: number, where: Where, cx: Ctx): Box {
	const items = c.components ?? [];
	const sel = items.find((x) => isSelect(x));
	if (sel) {
		const w = Math.min(400, width);
		const s = leaf(id(sel), renderLeaf(sel, cx.m, cx.hooks.ctx), w, where, {
			click: id(sel),
			w,
		});
		const kids = [s];
		if (cx.s.open === id(sel) && sel.type === C.STRING_SELECT)
			kids.push(dropdown(sel, w, s.h, cx));
		// the row is dragged by its select
		return { id: id(c), x: 0, y: 0, w, h: s.h, kids, drag: true };
	}
	const kids: Box[] = [];
	let x = 0;
	let y = 0;
	let line = 0;
	for (const b of items) {
		const box = buttonBox(b, where, cx);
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
function dropdown(sel: Part, w: number, top: number, cx: Ctx): Box {
	const kids: Box[] = [];
	let y = 4;
	for (const o of (sel.options ?? []) as Item[]) {
		const html = `<div class="ed-option">${o.emoji?.name ? `<span>${escapeHtml(o.emoji.name)}</span>` : ""}<div><div class="ed-option-label">${escapeHtml(o.label ?? "")}</div>${o.description ? `<div class="ed-option-desc">${escapeHtml(o.description)}</div>` : ""}</div></div>`;
		const b = leaf(id(o), html, w - 8, "top", {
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
function mosaic(items: Item[], width: number) {
	const W = Math.min(width, 600);
	const n = items.length;
	const r: { x: number; y: number; w: number; h: number }[] = [];
	if (n === 1) {
		const size = imageSize(items[0]!.media?.url ?? "");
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

function galleryBox(c: Part, width: number, cx: Ctx): Box {
	const items = (c.items ?? []) as Item[];
	const { rects, w, h } = mosaic(items, width);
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

function sectionBox(c: Part, width: number, where: Where, cx: Ctx): Box {
	const acc = c.accessory;
	const thumb = acc?.type === C.THUMBNAIL;
	const side: Box | undefined = !acc
		? undefined
		: thumb
			? {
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
				}
			: buttonBox(acc, where, cx);
	const textW = width - (side ? side.w + 12 : 0);
	const texts: Box[] = [];
	let y = 0;
	for (const t of c.components ?? []) {
		const b = textBox(t, textW, where, cx);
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

function containerBox(c: Part, width: number, cx: Ctx): Box {
	const inner = blockList(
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

function blockBox(c: Part, width: number, where: Where, cx: Ctx): Box {
	switch (c.type) {
		case C.TEXT_DISPLAY:
			return textBox(c, width, where, cx);
		case C.ROW:
			return rowBox(c, width, where, cx);
		case C.SECTION:
			return sectionBox(c, width, where, cx);
		case C.MEDIA_GALLERY:
			return galleryBox(c, width, cx);
		case C.CONTAINER:
			return containerBox(c, width, cx);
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
				...leaf(id(c), renderLeaf(c, cx.m, cx.hooks.ctx), width, where),
				w: width,
				click: id(c),
				drag: true,
			};
	}
}

/** A list of blocks, top to bottom (an empty one: a place to drop into). */
function blockList(
	list: Part[],
	width: number,
	where: Where,
	cx: Ctx,
	owner?: Part,
): { boxes: Box[]; h: number } {
	const gap = where === "modal" ? 16 : isV2(cx.s.doc) ? 8 : 6;
	if (!list.length) {
		const b = leaf(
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
		const b = blockBox(c, width, where, cx);
		boxes.push({ ...b, y });
		y += b.h + gap;
	}
	return { boxes, h: y - gap };
}

function messageBoxes(d: MessageDoc, cx: Ctx): { boxes: Box[]; h: number } {
	const name = "inter·punct";
	const ephemeral = ((d.flags ?? 0) & FLAG.EPHEMERAL) !== 0;
	const boxes: Box[] = [];
	let y = 24;
	if (!isV2(d)) {
		if (d.content) {
			const b = leaf(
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
	const list = blockList(d.components ?? [], BODY_W, "top", cx);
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

function modalBoxes(d: ModalDoc, cx: Ctx): { boxes: Box[]; h: number } {
	const x = MSG_X;
	const head = leaf(
		"title",
		`<div class="modal-title">${escapeHtml(d.title)}</div>`,
		MODAL_W - 32,
		"modal",
		{ click: "title" },
	);
	const list = blockList(d.components, MODAL_W - 32, "modal", cx);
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

function paletteBoxes(cx: Ctx): { boxes: Box[]; h: number } {
	const boxes: Box[] = [];
	let y = 0;
	let n = 0;
	for (const [title, items] of cx.hooks.palette(cx.s)) {
		const t = leaf(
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
function layout(s: CanvasState, hooks: CanvasHooks) {
	const cx: Ctx = {
		s,
		hooks,
		m: hooks.message(isModal(s.doc) ? {} : s.doc),
	};
	const pal = paletteBoxes(cx);
	const main = isModal(s.doc)
		? modalBoxes(s.doc, cx)
		: messageBoxes(s.doc, cx);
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
/** A press that may become a click: what it would do, and where it started. */
let press: { run: () => void; x: number; y: number; e: Event } | null = null;

/**
 * A click is a press and a release close together, seen here rather than as a DOM click: the
 * canvas redraws between the two, and a click needs both on the same element.
 */
function pressed(e: PointerEvent, run: (() => void) | undefined) {
	// the innermost part pressed wins (a button, not the row around it)
	if (!run || e.button !== 0 || press?.e === e.nativeEvent) return;
	press = { run, x: e.clientX, y: e.clientY, e: e.nativeEvent };
}

document.addEventListener(
	"pointerup",
	(e) => {
		const p = press;
		press = null;
		if (!p || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= CLICK_SLOP)
			return;
		p.run();
		// the DOM click that follows was handled here (the page's own click would clear the selection)
		const eat = (c: Event) => c.stopPropagation();
		document.addEventListener("click", eat, { capture: true, once: true });
		setTimeout(() => document.removeEventListener("click", eat, true));
	},
	true,
);
document.addEventListener("pointercancel", () => (press = null), true);

/** A part's HTML: a click selects it (the page's own buttons and links do nothing here). */
function Html(props: {
	html: string;
	where: Where;
	cls?: string;
	w: number;
	h: number;
	selected: boolean;
	onClick?: () => void;
}) {
	return (
		<div
			className={`ed-leaf ${props.where}${props.cls ? ` ${props.cls}` : ""}${props.selected ? " sel" : ""}${props.onClick ? " clickable" : ""}`}
			style={{ width: props.w, height: props.h }}
			onPointerDown={(e) => pressed(e, props.onClick)}
			onClick={(e) => e.preventDefault()}
			dangerouslySetInnerHTML={{ __html: props.html }}
		/>
	);
}

function Grip(props: { onClick: () => void; selected: boolean }) {
	return (
		<div
			className={`ed-grip${props.selected ? " sel" : ""}`}
			title="Drag to move it; click to select it"
			onPointerDown={(e) => pressed(e, props.onClick)}
		>
			⋮⋮
		</div>
	);
}

// ---------------------------------------------------------------- the ghost

/** A box and what's in it as plain HTML, placed as the canvas places them. */
function ghostHtml(b: Box, x = 0, y = 0): string {
	const at = `position:absolute;left:${x}px;top:${y}px;width:${b.w}px;height:${b.h}px`;
	const own =
		b.html === undefined
			? ""
			: `<div class="ed-leaf ${b.where ?? "top"}${b.cls ? ` ${b.cls}` : ""}" style="${at};margin:-${PAD}px">${b.html}</div>`;
	return own + b.kids.map((k) => ghostHtml(k, x + k.x, y + k.y)).join("");
}

function findBox(boxes: Box[], key: string): Box | undefined {
	for (const b of boxes) {
		if (b.id === key) return b;
		const k = findBox(b.kids, key);
		if (k) return k;
	}
	return undefined;
}

/**
 * The part being dragged, under the pointer where it was grabbed, while the part itself shows
 * where it would land. It's HTML over the canvas, not part of the SVG, so dragology leaves it be.
 */
const ghost = {
	el: null as HTMLDivElement | null,
	grab: { x: 0, y: 0 },
	show(host: HTMLElement, box: Box, grab: { x: number; y: number }) {
		if (!this.el) {
			this.el = document.createElement("div");
			this.el.className = "ed-ghost";
		}
		host.append(this.el);
		this.el.innerHTML = ghostHtml(box);
		this.el.style.width = `${box.w}px`;
		this.el.style.height = `${box.h}px`;
		this.grab = grab;
	},
	move(x: number, y: number) {
		if (!this.el?.isConnected) return;
		this.el.style.transform = `translate(${x - this.grab.x}px, ${y - this.grab.y}px)`;
	},
	hide() {
		this.el?.remove();
	},
};

let pointer = { x: 0, y: 0 };
document.addEventListener(
	"pointermove",
	(e) => {
		pointer = { x: e.clientX, y: e.clientY };
		ghost.move(pointer.x, pointer.y);
	},
	true,
);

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
function slotSpan(st: CanvasState, key: string): [number, number] {
	const { boxes } = layout(st, hooks);
	const doc = st.doc;
	const self = boxAt(boxes, key);
	const at = find(doc, key);
	if (!self || !at) return [0, 0];
	// the list its block is in: a container's, or the message's or modal's own
	let holder = at.owner;
	while (holder && holder.type !== C.CONTAINER)
		holder = find(doc, holder._k!)?.owner ?? null;
	const c = holder ? boxAt(boxes, holder._k!) : undefined;
	const list: [number, number] = c
		? [c.x + 16, c.x + c.w - 16]
		: isModal(doc)
			? [MSG_X + 16, MSG_X + MODAL_W - 16]
			: [BODY_X, BODY_X + BODY_W];
	const o = at.owner;
	const items = o?.type === C.MEDIA_GALLERY ? o.items : o?.components;
	const among =
		!!o &&
		(o.type === C.ROW || o.type === C.MEDIA_GALLERY) &&
		(items?.length ?? 0) > 1;
	if (o?.type === C.STRING_SELECT) return [self.x, self.x + self.w];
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

const noop = () => {};

let hooks!: CanvasHooks;
/** the key of the part being dragged (for `dropped`) */
let dragging: string | null = null;

const draggable: Draggable<CanvasState> = ({ state, d, draggedId }) => {
	const { boxes } = layout(state, hooks);
	const items = paletteItems(boxes);

	/** Where `key` (a part, or a palette item's key) can go. */
	const spec = (key: string) => {
		dragging = key;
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
			d.fixed(st).with(alongLine(st, slotSpan(st, key)));
		return d.closest(states.map(line)).whenFar(stay);
	};

	const draw = (b: Box): JSX.Element => (
		<g
			id={b.id}
			transform={translate(b.x, b.y)}
			dragologyZIndex={
				draggedId === b.id
					? "/2"
					: b.top
						? "/1"
						: b.bottom
							? "/-1"
							: false
			}
			// dragology waits for the drag threshold only where something has an onClick (else a
			// press starts a drag at once); clicks themselves are seen by `pressed`
			onClick={b.drag ? noop : undefined}
			// faint where it would land: the ghost is what's held
			opacity={draggedId === b.id ? 0.4 : 1}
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
						onClick={
							b.item
								? () => hooks.add(b.item!)
								: b.click !== undefined
									? () => hooks.click(b.click!)
									: undefined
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
						onClick={() => hooks.click(b.id)}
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

/** Draws the canvas in `el`; returns the function that draws it again for a state. */
export function mountCanvas(
	el: HTMLElement,
	h: CanvasHooks,
): (s: CanvasState) => void {
	hooks = h;
	const root = createRoot(el);
	let last: CanvasState | undefined;
	let shown: string | null = null;
	const status = (st: DragStatus<CanvasState>) => {
		el.classList.toggle("ed-dragging", st.type === "dragging");
		if (st.type !== "dragging") {
			shown = null;
			ghost.hide();
			return;
		}
		const key = st.behaviorCtx.draggedId;
		if (!key || shown === key) return;
		shown = key;
		hooks.dragStart();
		const box = findBox(layout(st.startState, hooks).boxes, key);
		if (!box) return;
		const grab = st.behaviorCtx.anchorPos;
		ghost.show(el, box, { x: grab.x, y: grab.y });
		ghost.move(pointer.x, pointer.y);
	};
	const render = (s: CanvasState) => {
		last = s;
		const { h: height } = layout(s, hooks);
		const width = Math.max(BODY_X + BODY_W, MSG_X + MODAL_W) + 24;
		root.render(
			<DraggableRenderer
				draggable={draggable}
				state={s}
				width={width}
				height={height + 240}
				dragThreshold={CLICK_SLOP}
				showDebugOverlay={overlay}
				onDragStatus={status}
				onDropState={(next) => {
					const key = dragging;
					dragging = null;
					hooks.dropped(next, key);
				}}
			/>,
		);
	};
	redraw = () => {
		if (last) render(last);
	};
	return render;
}

/** dragology's own picture of a drag: its drop spots and how far the pointer is from each. */
let overlay = false;
export function showDropSpots(on: boolean): void {
	overlay = on;
	redraw();
}
