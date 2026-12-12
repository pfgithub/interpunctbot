// The components editor (/editor, or `npm run editor`): a message or a modal drawn as the
// demo draws them (render.ts, with `edit` on: every part carries its path in the JSON).
// Click a part to edit it in a popover beside it; drag parts to move them, and drag them
// in from the palette on the left (SortableJS: nested lists, between lists, animated).
// The JSON goes in and out by paste and copy (the buttons, or Ctrl+V / Ctrl+C anywhere),
// and by the URL's hash (the demo's "Open in editor"). The last document is kept in
// localStorage.

import {
	allComponents,
	COMPONENT as C,
	FLAG,
	type Component,
	type Embed,
	type Names,
	type ViewMessage,
} from "../flow/view.ts";
import { escapeHtml } from "./markdown.ts";
import { renderMessage, renderModal, type RenderContext } from "./render.ts";
import { readEditorLink } from "./share.ts";
import Sortable from "sortablejs";

type Json = Record<string, unknown>;
type MessageDoc = {
	content?: string;
	embeds?: Embed[];
	components?: Component[];
	flags?: number;
};
type ModalDoc = { title: string; custom_id?: string; components: Component[] };
type Doc = MessageDoc | ModalDoc;

const STORE = "components-editor";
const BOT = "inter·punct";

let doc: Doc = sampleMessage();
let names: Names = {};
/** the selected part's path ("" the message or modal itself), or null */
let selected: string | null = null;

const $ = <T extends HTMLElement = HTMLElement>(sel: string) =>
	document.querySelector<T>(sel)!;
const preview = $("#ed-preview");
const pop = $("#ed-pop");

// ---------------------------------------------------------------- documents

function isModal(d: Doc): d is ModalDoc {
	return "title" in d;
}

function isV2(): boolean {
	return !isModal(doc) && ((doc.flags ?? 0) & FLAG.V2) !== 0;
}

function sampleMessage(): MessageDoc {
	return {
		flags: FLAG.V2,
		components: [
			{
				type: C.CONTAINER,
				components: [
					{
						type: C.TEXT_DISPLAY,
						content: "## A heading\nSome text with **markdown**.",
					},
					{
						type: C.SECTION,
						components: [
							{
								type: C.TEXT_DISPLAY,
								content: "A section: text beside a button",
							},
						],
						accessory: {
							type: C.BUTTON,
							style: 2,
							label: "Edit",
							custom_id: "edit",
						},
					},
				],
			},
			{
				type: C.ROW,
				components: [
					{
						type: C.BUTTON,
						style: 1,
						label: "Button",
						custom_id: "button",
					},
				],
			},
		],
	};
}

function sampleModal(): ModalDoc {
	return {
		title: "Form",
		custom_id: "form",
		components: [
			{
				type: C.LABEL,
				label: "Question",
				component: {
					type: C.TEXT_INPUT,
					custom_id: "answer",
					style: 1,
				},
			},
		],
	};
}

/** A message or a modal from pasted JSON: the payload, an interaction response's data, a
 * components list, or Discohook's export. A string says why it isn't one. */
function normalise(raw: unknown): Doc | string {
	let x = raw;
	if (x && typeof x === "object" && !Array.isArray(x)) {
		const o = x as Json;
		const first: unknown = Array.isArray(o.messages)
			? (o.messages as unknown[])[0]
			: undefined;
		if (first && typeof first === "object" && "data" in first)
			x = first.data;
		else if ("type" in o && o.data && typeof o.data === "object")
			x = o.data;
	}
	if (Array.isArray(x)) {
		const list = x as Component[];
		return {
			flags: list.some((c) => c.type !== C.ROW) ? FLAG.V2 : 0,
			components: list,
		};
	}
	if (!x || typeof x !== "object") return "That isn't a message or a modal.";
	const o = x as Json;
	if (typeof o.title === "string")
		return {
			...o,
			components: (o.components as Component[]) ?? [],
		};
	if ("components" in o || "content" in o || "embeds" in o) return o;
	return "That isn't a message or a modal: no components, content or title.";
}

// ---------------------------------------------------------------- paths

type Key = string | number;

function keys(path: string): Key[] {
	return path
		? path.split("/").map((k) => (/^\d+$/.test(k) ? Number(k) : k))
		: [];
}

function child(o: unknown, k: Key): unknown {
	return o != null && typeof o === "object" && Object.hasOwn(o, k)
		? // eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn)
			(o as Json)[k]
		: undefined;
}

function get(path: string, from: unknown = doc): unknown {
	return keys(path).reduce(child, from);
}

/** Sets (or, for undefined, deletes) the value at `path` under `from`, making objects on
 * the way. */
function put(from: unknown, path: string, value: unknown): void {
	const ks = keys(path);
	let o = from as Json;
	for (const k of ks.slice(0, -1)) {
		if (child(o, k) === undefined || typeof child(o, k) !== "object")
			o[k] = {};
		o = child(o, k) as Json;
	}
	const last = ks.at(-1)!;
	if (value === undefined) delete o[last];
	else o[last] = value;
}

/** The part a selection edits: the title and content are fields of the document itself. */
function nodePath(path: string): string {
	return path === "title" || path === "content" ? "" : path;
}

/** The list a part is in, and where. */
function placeOf(path: string): { list: string; index: number } | undefined {
	const ks = keys(path);
	const last = ks.at(-1);
	return typeof last === "number"
		? { list: ks.slice(0, -1).join("/"), index: last }
		: undefined;
}

function join(...parts: (string | number)[]): string {
	return parts.filter((p) => p !== "").join("/");
}

/** The parts a path goes through, from the document: what the breadcrumbs show. */
function ancestors(path: string): string[] {
	const out = [""];
	if (path === "title" || path === "content") return [...out, path];
	let at = "";
	for (const k of keys(path)) {
		at = join(at, k);
		if (typeof k === "number" || k === "accessory" || k === "component")
			out.push(at);
	}
	return out;
}

function parentOf(path: string): string | null {
	if (path === "") return null;
	const a = ancestors(path);
	// a label's input is edited with its label
	return a.at(-2) ?? "";
}

// ---------------------------------------------------------------- names

const TYPE_NAMES = new Map<number, string>([
	[C.ROW, "Row"],
	[C.BUTTON, "Button"],
	[C.STRING_SELECT, "Select"],
	[C.TEXT_INPUT, "Text input"],
	[C.USER_SELECT, "User select"],
	[C.ROLE_SELECT, "Role select"],
	[C.MENTIONABLE_SELECT, "Mentionable select"],
	[C.CHANNEL_SELECT, "Channel select"],
	[C.SECTION, "Section"],
	[C.TEXT_DISPLAY, "Text"],
	[C.THUMBNAIL, "Thumbnail"],
	[C.MEDIA_GALLERY, "Media gallery"],
	[C.FILE, "File"],
	[C.SEPARATOR, "Separator"],
	[C.CONTAINER, "Container"],
	[C.LABEL, "Label"],
	[C.FILE_UPLOAD, "File upload"],
	[C.RADIO_GROUP, "Radio group"],
	[C.CHECKBOX_GROUP, "Checkbox group"],
	[C.CHECKBOX, "Checkbox"],
]);

function nameOfPart(path: string): string {
	if (path === "") return isModal(doc) ? "Modal" : "Message";
	if (path === "title") return "Title";
	if (path === "content") return "Content";
	if (/^embeds\/\d+$/.test(path)) return "Embed";
	const c = get(path) as Component | undefined;
	return (c && TYPE_NAMES.get(c.type)) ?? `Type ${c?.type}`;
}

// ---------------------------------------------------------------- templates

function freshId(prefix: string): string {
	const used = new Set(
		allComponents(doc.components ?? []).map((c) => c.custom_id),
	);
	if (!used.has(prefix)) return prefix;
	for (let i = 2; ; i++)
		if (!used.has(`${prefix}_${i}`)) return `${prefix}_${i}`;
}

const IMAGE = "https://cdn.discordapp.com/embed/avatars/0.png";

/** Something the palette adds: dragged into a list, or clicked. */
type Item = { name: string; type: number; make: () => Component };

const button = (): Component => ({
	type: C.BUTTON,
	style: 2,
	label: "Button",
	custom_id: freshId("button"),
});
const text = (content = "Text"): Component => ({
	type: C.TEXT_DISPLAY,
	content,
});
const stringSelect = (): Component => ({
	type: C.STRING_SELECT,
	custom_id: freshId("select"),
	placeholder: "Make a selection",
	options: [
		{ label: "Option 1", value: "1" },
		{ label: "Option 2", value: "2" },
	],
});

/** A modal input of `type`, keeping `old`'s custom_id. */
function input(type: number, old?: Component): Component {
	const custom_id = old?.custom_id ?? freshId("field");
	const options = [
		{ label: "Option 1", value: "1" },
		{ label: "Option 2", value: "2" },
	];
	switch (type) {
		case C.TEXT_INPUT:
			return { type, custom_id, style: 1 };
		case C.STRING_SELECT:
		case C.RADIO_GROUP:
		case C.CHECKBOX_GROUP:
			return { type, custom_id, options };
		default:
			return { type, custom_id };
	}
}

const labelled = (label: string, type: number, style?: number) => () => {
	const c = input(type);
	if (style) c.style = style;
	return { type: C.LABEL, label, component: c };
};

const row = (...components: Component[]): Component => ({
	type: C.ROW,
	components,
});

const LAYOUT: Item[] = [
	{ name: "Text", type: C.TEXT_DISPLAY, make: () => text() },
	{
		name: "Section",
		type: C.SECTION,
		make: () => ({
			type: C.SECTION,
			components: [text("Text beside a button")],
			accessory: button(),
		}),
	},
	{
		name: "Container",
		type: C.CONTAINER,
		make: () => ({ type: C.CONTAINER, components: [] }),
	},
	{
		name: "Separator",
		type: C.SEPARATOR,
		make: () => ({ type: C.SEPARATOR, divider: true, spacing: 1 }),
	},
];
const INTERACTIVE: Item[] = [
	{ name: "Button", type: C.BUTTON, make: button },
	{ name: "Select menu", type: C.ROW, make: () => row(stringSelect()) },
];
const MEDIA: Item[] = [
	{
		name: "Image gallery",
		type: C.MEDIA_GALLERY,
		make: () => ({
			type: C.MEDIA_GALLERY,
			items: [{ media: { url: IMAGE } }],
		}),
	},
	{
		name: "File",
		type: C.FILE,
		make: () => ({ type: C.FILE, file: { url: "attachment://file.txt" } }),
	},
];
const FIELDS: Item[] = [
	["Short answer", "Question", C.TEXT_INPUT, 1],
	["Paragraph", "Question", C.TEXT_INPUT, 2],
	["Dropdown", "Choose", C.STRING_SELECT],
	["User select", "User", C.USER_SELECT],
	["Role select", "Role", C.ROLE_SELECT],
	["Channel select", "Channel", C.CHANNEL_SELECT],
	["Radio group", "Choose one", C.RADIO_GROUP],
	["Checkboxes", "Choose", C.CHECKBOX_GROUP],
	["Checkbox", "Agree", C.CHECKBOX],
	["File upload", "File", C.FILE_UPLOAD],
].map(([name, label, type, style]) => ({
	name: name as string,
	type: C.LABEL,
	make: labelled(
		label as string,
		type as number,
		style as number | undefined,
	),
}));

/** The palette's groups for the document. */
function palette(): [string, Item[]][] {
	if (isModal(doc))
		return [
			["Fields", FIELDS],
			["Layout", [LAYOUT[0]!]],
		];
	if (!isV2()) return [["Interactive", INTERACTIVE]];
	return [
		["Layout", LAYOUT],
		["Interactive", INTERACTIVE],
		["Media", MEDIA],
	];
}

function paletteItem(name: string): Item | undefined {
	return palette()
		.flatMap(([, items]) => items)
		.find((i) => i.name === name);
}

/** What a list holds. */
function listKind(list: string): string {
	const ks = keys(list);
	if (ks.length === 1)
		return isModal(doc) ? "modal" : isV2() ? "v2" : "legacy";
	if (ks.at(-1) === "+accessory") return "slot";
	// a section's button: dragged out, never into
	if (ks.at(-1) === "+section") return "accessory";
	const owner = get(ks.slice(0, -1).join("/")) as Component | undefined;
	switch (owner?.type) {
		case C.CONTAINER:
			return "container";
		case C.SECTION:
			return "section";
		case C.ROW:
			return isModal(doc) ? "modal-row" : "row";
		default:
			return "";
	}
}

const TOP_LEVEL: readonly number[] = [
	C.ROW,
	C.TEXT_DISPLAY,
	C.SECTION,
	C.MEDIA_GALLERY,
	C.FILE,
	C.SEPARATOR,
	C.CONTAINER,
];

/** Whether a part of `type` may go in `list` (`moving`: the part's own path, when it
 * moves within the document; it doesn't count towards the list's limit). */
function accepts(list: string, type: number, moving?: string): boolean {
	const items = ((get(list) as Component[] | undefined) ?? []).filter(
		(_, i) => join(list, i) !== moving,
	);
	switch (listKind(list)) {
		// a button outside a row gets a row of its own (`putPart`)
		case "v2":
			return TOP_LEVEL.includes(type) || type === C.BUTTON;
		case "container":
			return (
				(TOP_LEVEL.includes(type) && type !== C.CONTAINER) ||
				type === C.BUTTON
			);
		case "slot":
			return type === C.BUTTON;
		case "section":
			return type === C.TEXT_DISPLAY && items.length < 3;
		case "row":
			return (
				type === C.BUTTON &&
				items.length < 5 &&
				items.every((c) => c.type === C.BUTTON)
			);
		case "legacy":
			return type === C.ROW || type === C.BUTTON;
		case "modal":
			return type === C.LABEL || type === C.TEXT_DISPLAY;
		default:
			return false;
	}
}

/** The list a part's own children go in (a container's, a section's texts, a row's). */
function innerList(path: string): string | undefined {
	if (path === "content" || path === "title") return undefined;
	if (path === "") return "components";
	const c = get(path) as Component | undefined;
	return c &&
		(c.type === C.CONTAINER || c.type === C.SECTION || c.type === C.ROW)
		? join(path, "components")
		: undefined;
}

// ---------------------------------------------------------------- history

const past: string[] = [];
let pos = -1;
let lastKey = "";
let lastAt = 0;

/** Records the document after a change: typing in one field within a second is one step. */
function commit(key = ""): void {
	const state = JSON.stringify(doc);
	if (state === past[pos]) return;
	const now = Date.now();
	if (
		key &&
		key === lastKey &&
		now - lastAt < 1000 &&
		pos === past.length - 1
	)
		past[pos] = state;
	else {
		past.splice(pos + 1);
		past.push(state);
		pos = past.length - 1;
	}
	lastKey = key;
	lastAt = now;
	localStorage.setItem(STORE, JSON.stringify({ doc, names }));
}

function travel(by: number): void {
	const to = pos + by;
	if (to < 0 || to >= past.length) return;
	pos = to;
	lastKey = "";
	doc = JSON.parse(past[pos]!) as Doc;
	if (selected != null && get(nodePath(selected)) === undefined)
		selected = null;
	localStorage.setItem(STORE, JSON.stringify({ doc, names }));
	draw(true);
}

function load(d: Doc, more: Names = {}): void {
	doc = d;
	names = { ...names, ...more };
	selected = null;
	lastKey = "";
	commit();
	draw(true);
}

// ---------------------------------------------------------------- drawing

function viewMessage(d: MessageDoc): ViewMessage {
	return {
		id: "editor",
		channelId: "editor",
		author: { id: "bot", name: BOT, bot: true },
		content: d.content ?? "",
		embeds: d.embeds ?? [],
		components: d.components ?? [],
		attachments: [],
		flags: d.flags ?? 0,
		reactions: [],
		edited: false,
		ephemeralFor: (d.flags ?? 0) & FLAG.EPHEMERAL ? "me" : undefined,
		pings: { users: [], everyone: false },
		timestamp: new Date().toISOString(),
		type: 0,
	};
}

function byKind(kind: string): string[] {
	return Object.values(names)
		.filter((n) => n.kind === kind)
		.map((n) => n.name);
}

/** Draws the preview (and, with `rebuild`, the popover's fields). */
function draw(rebuild = false): void {
	const ctx: RenderContext = { names, me: "me", edit: true };
	preview.innerHTML = isModal(doc)
		? `<div class="ed-modal">${renderModal(
				doc,
				{
					users: byKind("user"),
					roles: byKind("role"),
					channels: byKind("channel"),
					names: {},
				},
				ctx,
			)}</div>`
		: `<div class="messages ed-messages">${renderMessage(viewMessage(doc), ctx)}</div>`;
	for (const s of preview.querySelectorAll(".spoiler-box"))
		s.classList.add("revealed");
	drawPalette();
	sortables();
	drawIssues();
	drawJson();
	if (selected == null) {
		pop.hidden = true;
		return;
	}
	target(selected)?.classList.add("sel");
	if (rebuild || pop.hidden) drawPopover();
	place();
}

/** The element drawn for a part. */
function target(path: string): HTMLElement | null {
	if (path === "") return preview.querySelector<HTMLElement>(".msg, .modal");
	return preview.querySelector<HTMLElement>(
		`[data-path="${CSS.escape(path)}"]`,
	);
}

function box(path: string): DOMRect | undefined {
	return target(path)?.getBoundingClientRect();
}

/** Puts the popover beside the preview, level with the selection (below it when the
 * window is too narrow). */
function place(): void {
	if (selected == null || pop.hidden) return;
	const r = box(selected);
	if (!r) return;
	const area = preview.getBoundingClientRect();
	const w = pop.offsetWidth;
	// no room beside the preview: a sheet along the bottom of the window
	const docked = area.right + 16 + 360 > window.innerWidth - 8;
	pop.classList.toggle("docked", docked);
	document.body.classList.toggle("pop-docked", docked);
	if (docked) {
		pop.style.left = "";
		pop.style.top = "";
		if (r.bottom > window.innerHeight - pop.offsetHeight || r.top < 56)
			target(selected)?.scrollIntoView({
				block: "nearest",
			});
		return;
	}
	const h = pop.offsetHeight;
	pop.style.left = `${Math.min(area.right + 16, window.innerWidth - w - 8)}px`;
	pop.style.top = `${Math.max(56, Math.min(r.top, window.innerHeight - h - 8))}px`;
}

// ---------------------------------------------------------------- the palette and dragging

const paletteEl = $("#ed-palette");

function drawPalette(): void {
	const legacy = !isModal(doc) && !isV2();
	paletteEl.innerHTML =
		palette()
			.map(
				([title, items]) =>
					`<h3>${escapeHtml(title)}</h3><div class="pal-list">${items
						.map(
							(i) =>
								`<div class="pal-item" data-item="${escapeHtml(i.name)}" data-type="${i.type}" title="Drag it into the message, or click to add it">${escapeHtml(i.name)}</div>`,
						)
						.join("")}</div>`,
			)
			.join("") +
		(legacy
			? `<h3>Message</h3><div class="pal-buttons">${
					(doc as MessageDoc).content
						? ""
						: '<button data-cmd="add-content">Content</button>'
				}<button data-cmd="add-embed">Embed</button></div>`
			: "") +
		'<p class="pal-hint">Drag into the message, or click to add to the selection (or after it).</p>';
	for (const list of paletteEl.querySelectorAll<HTMLElement>(".pal-list"))
		Sortable.create(list, {
			group: { name: "parts", pull: "clone", put: false },
			sort: false,
			animation: 150,
			forceFallback: true,
			fallbackClass: "ed-dragging",
			onStart: startDrag,
			onEnd: dropped,
		});
}

/** A drag starts: the popover hides, and a button shows the slots beside texts. */
function startDrag(e: Sortable.SortableEvent): void {
	pop.hidden = true;
	document.body.classList.toggle(
		"ed-drag-button",
		draggedType(e.item) === C.BUTTON,
	);
}

/** The type of what is being dragged: a palette item, or a part of the document. */
function draggedType(el: HTMLElement): number | undefined {
	if (el.dataset.type) return Number(el.dataset.type);
	return (get(el.dataset.path ?? "") as Component | undefined)?.type;
}

/** Every list in the preview takes drops (what it accepts: `accepts`). */
function sortables(): void {
	for (const el of preview.querySelectorAll<HTMLElement>("[data-list]"))
		Sortable.create(el, {
			group: {
				name: "parts",
				put: (to, _from, dragged) => {
					const type = draggedType(dragged);
					return (
						type !== undefined &&
						accepts(to.el.dataset.list!, type, dragged.dataset.path)
					);
				},
			},
			draggable: "[data-path]",
			animation: 150,
			forceFallback: true,
			fallbackOnBody: true,
			fallbackClass: "ed-dragging",
			ghostClass: "ed-ghost",
			swapThreshold: 0.65,
			emptyInsertThreshold: 12,
			onStart: startDrag,
			onEnd: dropped,
		});
}

/** The path of a part (found by identity: indices shift as parts move). */
function pathOf(
	part: unknown,
	from: unknown = doc,
	at = "",
): string | undefined {
	if (from === part) return at;
	if (!from || typeof from !== "object") return undefined;
	for (const [k, v] of Object.entries(from)) {
		if (
			k !== "components" &&
			k !== "accessory" &&
			k !== "component" &&
			!/^\d+$/.test(k)
		)
			continue;
		const found = pathOf(part, v, join(at, k));
		if (found !== undefined) return found;
	}
	return undefined;
}

/** A drop: the document changes to match, and the preview is drawn from it again. */
function dropped(e: Sortable.SortableEvent): void {
	// after Sortable has finished with the elements it moved
	setTimeout(() => drop(e), 0);
}

/**
 * Puts a part in a list, and returns it (or what holds it): a button outside a row gets a
 * row of its own, and a button in a text's slot makes the text a section.
 */
function putPart(list: string, index: number, made: Component): Component {
	if (listKind(list) === "slot") {
		const textPath = list.slice(0, -"/+accessory".length);
		const spot = placeOf(textPath)!;
		const l = listAt(spot.list);
		const section: Component = {
			type: C.SECTION,
			components: [l[spot.index] as Component],
			accessory: made,
		};
		l.splice(spot.index, 1, section);
		return made;
	}
	const l = listAt(list);
	const wrapped =
		made.type === C.BUTTON && listKind(list) !== "row" ? row(made) : made;
	l.splice(index < 0 ? l.length : index, 0, wrapped);
	return made;
}

/** Removes the rows a move left empty. */
function dropEmptyRows(
	list: Component[] = listAt("components") as Component[],
): void {
	for (let i = list.length - 1; i >= 0; i--) {
		const c = list[i]!;
		if (c.type === C.ROW && !c.components?.length) list.splice(i, 1);
		else if (c.type === C.CONTAINER) dropEmptyRows(c.components ?? []);
	}
}

function drop(e: Sortable.SortableEvent): void {
	document.body.classList.remove("ed-drag-button");
	const toList = e.to.dataset.list;
	const index = e.newDraggableIndex ?? e.newIndex ?? 0;
	if (toList === undefined) {
		// dropped back where it came from
		draw(true);
		return;
	}
	if (e.item.dataset.item !== undefined) {
		e.item.remove();
		const item = paletteItem(e.item.dataset.item);
		if (!item) return draw(true);
		const made = putPart(toList, index, item.make());
		selected = pathOf(made) ?? null;
		changed("", true);
		return;
	}
	const fromList = e.from.dataset.list;
	const old = e.oldDraggableIndex ?? e.oldIndex ?? 0;
	if (fromList === undefined) return draw(true);
	const source = listAt(fromList);
	if (fromList === toList && old === index) return draw(true);
	// a slot's text, found again after the move (its index can shift)
	const slotText =
		listKind(toList) === "slot"
			? get(toList.slice(0, -"/+accessory".length))
			: undefined;
	if (fromList.endsWith("/+section")) {
		dragOutOfSection(fromList.slice(0, -"/+section".length), toList, index);
		return;
	}
	const [moved] = source.splice(old, 1) as Component[];
	const into = slotText ? `${pathOf(slotText)}/+accessory` : toList;
	putPart(into, index, moved!);
	dropEmptyRows();
	selected = pathOf(moved) ?? null;
	changed("", true);
}

/** A section's button dragged out: the section becomes its texts, and the button goes
 * where it was dropped (found again by identity, as the paths shift). */
function dragOutOfSection(
	sectionPath: string,
	toList: string,
	index: number,
): void {
	const sp = placeOf(sectionPath);
	if (!sp) return draw(true);
	const l = listAt(sp.list);
	const section = l[sp.index] as Component;
	const moved = section.accessory;
	if (!moved) return draw(true);
	const slot = listKind(toList) === "slot";
	const slotText = slot
		? get(toList.slice(0, -"/+accessory".length))
		: undefined;
	const dest = slot ? undefined : listAt(toList);
	// the button was in none of the target list's items: `index` is before what is there now
	const anchor = dest?.[index];
	l.splice(sp.index, 1, ...(section.components ?? []));
	if (slotText) putPart(`${pathOf(slotText)}/+accessory`, 0, moved);
	else {
		const at =
			anchor === section
				? sp.index
				: anchor === undefined
					? -1
					: dest!.indexOf(anchor);
		putPart(pathOf(dest) ?? toList, at, moved);
	}
	selected = pathOf(moved) ?? null;
	changed("", true);
}

// ---------------------------------------------------------------- fields

type Field = {
	/** the value's path under the part */
	k: string;
	label: string;
	kind:
		| "text"
		| "area"
		| "number"
		| "check"
		| "choice"
		| "emoji"
		| "color"
		| "list";
	choices?: [number | string, string][];
	hint?: string;
	placeholder?: string;
	/** a check that is on when the key is missing (Discord's default) */
	on?: boolean;
	/** a check stored as true and false, not true and missing */
	keep?: boolean;
	/** a list's columns, and a new item */
	cols?: { k: string; label: string; kind: "text" | "check" | "emoji" }[];
	blank?: () => Json;
	/** sets the value itself (then the popover is drawn again) */
	set?: (node: Json, value: unknown) => void;
	max?: number;
	/** a flag's bit (k: "flags") */
	bit?: number;
};

const STYLES: [number, string][] = [
	[1, "Primary"],
	[2, "Secondary"],
	[3, "Success"],
	[4, "Danger"],
	[5, "Link"],
];

function buttonFields(c: Component): Field[] {
	return [
		{ k: "label", label: "Label", kind: "text", max: 80 },
		{ k: "emoji", label: "Emoji", kind: "emoji" },
		{
			k: "style",
			label: "Style",
			kind: "choice",
			choices: STYLES,
			set: (node, v) => {
				node.style = v;
				if (v === 5) {
					delete node.custom_id;
					node.url ??= "https://example.com";
				} else {
					delete node.url;
					node.custom_id ??= freshId("button");
				}
			},
		},
		c.style === 5
			? { k: "url", label: "URL", kind: "text" }
			: { k: "custom_id", label: "Custom ID", kind: "text" },
		{ k: "disabled", label: "Disabled", kind: "check" },
	];
}

const OPTION_COLS: Field["cols"] = [
	{ k: "label", label: "Label", kind: "text" },
	{ k: "value", label: "Value", kind: "text" },
	{ k: "description", label: "Description", kind: "text" },
	{ k: "emoji", label: "Emoji", kind: "emoji" },
	{ k: "default", label: "Default", kind: "check" },
];

function optionsField(pre = ""): Field {
	return {
		k: pre + "options",
		label: "Options",
		kind: "list",
		cols: OPTION_COLS,
		blank: () => {
			const n =
				(
					(get(
						pre + "options",
						get(nodePath(selected ?? "")),
					) as unknown[]) ?? []
				).length + 1;
			return { label: `Option ${n}`, value: String(n) };
		},
	};
}

const SELECT_TYPES: [number, string][] = [
	[C.STRING_SELECT, "Options"],
	[C.USER_SELECT, "Users"],
	[C.ROLE_SELECT, "Roles"],
	[C.MENTIONABLE_SELECT, "Users and roles"],
	[C.CHANNEL_SELECT, "Channels"],
];

function selectFields(c: Component, pre = "", modal = false): Field[] {
	return [
		...(modal
			? []
			: [
					{
						k: pre + "type",
						label: "Selects",
						kind: "choice",
						choices: SELECT_TYPES,
						set: (node: Json, v: unknown) => {
							node.type = v;
							if (v === C.STRING_SELECT)
								node.options ??= stringSelect().options;
							else delete node.options;
						},
					} satisfies Field,
				]),
		{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
		{
			k: pre + "placeholder",
			label: "Placeholder",
			kind: "text",
			max: 150,
		},
		{ k: pre + "min_values", label: "At least", kind: "number" },
		{ k: pre + "max_values", label: "At most", kind: "number" },
		...(modal
			? [
					{
						k: pre + "required",
						label: "Required",
						kind: "check",
						on: true,
					} satisfies Field,
				]
			: [
					{
						k: pre + "disabled",
						label: "Disabled",
						kind: "check",
					} satisfies Field,
				]),
		...(c.type === C.STRING_SELECT ? [optionsField(pre)] : []),
	];
}

const INPUT_TYPES: [number, string][] = [
	[C.TEXT_INPUT, "Text"],
	[C.STRING_SELECT, "Dropdown"],
	[C.USER_SELECT, "User select"],
	[C.ROLE_SELECT, "Role select"],
	[C.MENTIONABLE_SELECT, "Mentionable select"],
	[C.CHANNEL_SELECT, "Channel select"],
	[C.RADIO_GROUP, "Radio group"],
	[C.CHECKBOX_GROUP, "Checkbox group"],
	[C.CHECKBOX, "Checkbox"],
	[C.FILE_UPLOAD, "File upload"],
];

/** A modal input's fields (`pre`: "component/" under a label). */
function inputFields(c: Component, pre: string): Field[] {
	const req: Field = {
		k: pre + "required",
		label: "Required",
		kind: "check",
		on: true,
	};
	switch (c.type) {
		case C.TEXT_INPUT:
			return [
				{
					k: pre + "style",
					label: "Size",
					kind: "choice",
					choices: [
						[1, "Short"],
						[2, "Paragraph"],
					],
				},
				{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
				{
					k: pre + "placeholder",
					label: "Placeholder",
					kind: "text",
					max: 100,
				},
				{ k: pre + "value", label: "Prefilled", kind: "area" },
				{ k: pre + "min_length", label: "Min length", kind: "number" },
				{ k: pre + "max_length", label: "Max length", kind: "number" },
				req,
			];
		case C.STRING_SELECT:
		case C.USER_SELECT:
		case C.ROLE_SELECT:
		case C.MENTIONABLE_SELECT:
		case C.CHANNEL_SELECT:
			return selectFields(c, pre, true);
		case C.RADIO_GROUP:
		case C.CHECKBOX_GROUP:
			return [
				{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
				req,
				optionsField(pre),
			];
		case C.CHECKBOX:
			return [
				{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
				{ k: pre + "value", label: "Checked", kind: "check" },
			];
		default:
			return [
				{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
				{ k: pre + "min_values", label: "At least", kind: "number" },
				{ k: pre + "max_values", label: "At most", kind: "number" },
				req,
			];
	}
}

function flag(bit: number, label: string, hint?: string): Field {
	return {
		k: "flags",
		bit,
		label,
		hint,
		kind: "check",
		set: (node, v) => {
			const flags = ((node.flags as number | undefined) ?? 0) & ~bit;
			node.flags = v ? flags | bit : flags;
		},
	};
}

/** The fields a selection edits. */
function fieldsFor(path: string): Field[] {
	if (path === "content")
		return [{ k: "content", label: "Content", kind: "area", max: 2000 }];
	if (path === "title" || (path === "" && isModal(doc)))
		return [
			{ k: "title", label: "Title", kind: "text", max: 45 },
			{ k: "custom_id", label: "Custom ID", kind: "text" },
		];
	if (path === "")
		return [
			...(isV2()
				? []
				: [
						{
							k: "content",
							label: "Content",
							kind: "area",
							max: 2000,
						} satisfies Field,
					]),
			{
				...flag(
					FLAG.V2,
					"Components v2",
					"Layouts: text, sections, containers. No content or embeds.",
				),
				set: (node, v) => {
					const d = node as MessageDoc;
					d.flags = v
						? (d.flags ?? 0) | FLAG.V2
						: (d.flags ?? 0) & ~FLAG.V2;
					// the content becomes the first text, and back
					if (v && d.content) {
						d.components = [
							text(d.content),
							...(d.components ?? []),
						];
						delete d.content;
					}
					const first = d.components?.[0];
					if (!v && first?.type === C.TEXT_DISPLAY && !d.content) {
						d.content = first.content;
						d.components = d.components!.slice(1);
					}
				},
			},
			flag(FLAG.EPHEMERAL, "Only you can see this (ephemeral)"),
			flag(FLAG.SUPPRESS_NOTIFICATIONS, "Silent"),
		];
	if (/^embeds\/\d+$/.test(path)) return [];
	const c = get(path) as Component | undefined;
	if (!c) return [];
	switch (c.type) {
		case C.TEXT_DISPLAY:
			return [
				{
					k: "content",
					label: "Text",
					kind: "area",
					max: 4000,
					hint: "Markdown: **bold**, # heading, -# small, [link](https://…), <@id>, <#id>",
				},
			];
		case C.BUTTON:
			return buttonFields(c);
		case C.STRING_SELECT:
		case C.USER_SELECT:
		case C.ROLE_SELECT:
		case C.MENTIONABLE_SELECT:
		case C.CHANNEL_SELECT:
			return selectFields(c);
		case C.TEXT_INPUT:
			return [
				{ k: "label", label: "Label", kind: "text", max: 45 },
				...inputFields(c, ""),
			];
		case C.SECTION:
			return [
				{
					k: "accessory",
					label: "Beside the text",
					kind: "choice",
					choices: [
						[C.BUTTON, "A button"],
						[C.THUMBNAIL, "A thumbnail"],
					],
					set: (node, v) => {
						node.accessory =
							v === C.THUMBNAIL
								? { type: C.THUMBNAIL, media: { url: IMAGE } }
								: button();
					},
				},
			];
		case C.THUMBNAIL:
			return [
				{ k: "media/url", label: "Image URL", kind: "text" },
				{ k: "description", label: "Alt text", kind: "text" },
				{ k: "spoiler", label: "Spoiler", kind: "check" },
			];
		case C.MEDIA_GALLERY:
			return [
				{
					k: "items",
					label: "Images",
					kind: "list",
					cols: [
						{ k: "media/url", label: "Image URL", kind: "text" },
						{ k: "description", label: "Alt text", kind: "text" },
						{ k: "spoiler", label: "Spoiler", kind: "check" },
					],
					blank: () => ({ media: { url: IMAGE } }),
				},
			];
		case C.FILE:
			return [
				{
					k: "file/url",
					label: "File",
					kind: "text",
					hint: "attachment://name of an attached file",
				},
				{ k: "spoiler", label: "Spoiler", kind: "check" },
			];
		case C.SEPARATOR:
			return [
				{
					k: "divider",
					label: "Line",
					kind: "check",
					on: true,
					keep: true,
				},
				{
					k: "spacing",
					label: "Space",
					kind: "choice",
					choices: [
						[1, "Small"],
						[2, "Large"],
					],
				},
			];
		case C.CONTAINER:
			return [
				{ k: "accent_color", label: "Accent", kind: "color" },
				{ k: "spoiler", label: "Spoiler", kind: "check" },
			];
		case C.LABEL: {
			const inner = c.component ?? { type: C.TEXT_INPUT };
			return [
				{ k: "label", label: "Label", kind: "text", max: 45 },
				{
					k: "description",
					label: "Description",
					kind: "text",
					max: 100,
				},
				{
					k: "component/type",
					label: "Input",
					kind: "choice",
					choices: INPUT_TYPES,
					set: (node, v) => {
						node.component = input(
							v as number,
							node.component as Component,
						);
					},
				},
				...inputFields(inner, "component/"),
			];
		}
		default:
			return [];
	}
}

// ---------------------------------------------------------------- the popover

let fields: Field[] = [];

function emojiText(e: unknown): string {
	if (!e || typeof e !== "object") return "";
	const { id, name, animated } = e as Component["emoji"] & object;
	return id ? `<${animated ? "a" : ""}:${name ?? "_"}:${id}>` : (name ?? "");
}

function parseEmoji(s: string): Component["emoji"] | undefined {
	const t = s.trim();
	if (!t) return undefined;
	const custom = /^<(a?):(\w+):(\d+)>$/.exec(t);
	return custom
		? {
				name: custom[2],
				id: custom[3],
				...(custom[1] ? { animated: true } : {}),
			}
		: { name: t };
}

/** The accent colours on offer: the bot's (blurple, green, the warning orange, the
 * destructive red) and more of Discord's, so messages use the same few. */
const ACCENTS: [number, string][] = [
	[0x5865f2, "Blurple"],
	[0x3498db, "Blue"],
	[0x1abc9c, "Teal"],
	[0x23a55a, "Green"],
	[0xf0b232, "Yellow"],
	[0xc46800, "Orange (warnings)"],
	[0xda373c, "Red (destructive)"],
	[0xeb459e, "Fuchsia"],
	[0x9b59b6, "Purple"],
	[0x80848e, "Grey"],
];

function hex(n: unknown): string {
	return typeof n === "number"
		? `#${n.toString(16).padStart(6, "0")}`
		: "#5865f2";
}

function control(f: Field, i: number, node: unknown): string {
	const v = get(f.k, node);
	const attr = `data-f="${i}"`;
	const str = (x: unknown) =>
		escapeHtml(
			x == null ? "" : typeof x === "string" ? x : JSON.stringify(x),
		);
	switch (f.kind) {
		case "text":
			return `<input type="text" ${attr} value="${str(v)}"${f.max ? ` maxlength="${f.max}"` : ""} placeholder="${str(f.placeholder)}">`;
		case "area":
			return `<textarea ${attr} rows="${Math.min(12, Math.max(3, String((v as string | undefined) ?? "").split("\n").length + 1))}"${f.max ? ` maxlength="${f.max}"` : ""}>${str(v)}</textarea>`;
		case "number":
			return `<input type="number" ${attr} value="${str(v)}" min="0">`;
		case "emoji":
			return `<input type="text" ${attr} value="${str(emojiText(v))}" placeholder="👋 or <:name:id>">`;
		case "check": {
			const on = f.bit
				? ((v as number | undefined) ?? 0) & f.bit
				: f.on
					? v !== false
					: v === true;
			return `<input type="checkbox" ${attr}${on ? " checked" : ""}>`;
		}
		case "choice": {
			const cur =
				f.k === "accessory" ? (v as Component | undefined)?.type : v;
			return `<select ${attr}>${f.choices!.map(([val, label]) => `<option value="${val}"${val === cur || (cur === undefined && val === f.choices![0]![0]) ? " selected" : ""}>${escapeHtml(label)}</option>`).join("")}</select>`;
		}
		case "color": {
			const cur = typeof v === "number" ? v : undefined;
			const custom =
				cur !== undefined && !ACCENTS.some(([c]) => c === cur);
			const swatch = (c: number | "none", name: string) =>
				`<button type="button" class="swatch${c === "none" ? " none" : ""}${(c === "none" ? cur === undefined : c === cur) ? " on" : ""}" ${attr} data-color="${c}" title="${name}"${c === "none" ? "" : ` style="--c:${hex(c)}"`}></button>`;
			return `<div class="swatches">${swatch("none", "None")}${ACCENTS.map(([c, name]) => swatch(c, name)).join("")}<label class="swatch custom${custom ? " on" : ""}" title="Custom colour"${custom ? ` style="--c:${hex(cur)}"` : ""}><input type="color" ${attr} value="${hex(cur)}"></label></div>`;
		}
		case "list": {
			const list = (v as Json[] | undefined) ?? [];
			return `<div class="ef-list">${list
				.map(
					(item, j) =>
						`<div class="ef-item">${f
							.cols!.map((col) => {
								const cv = get(col.k, item);
								const a = `${attr} data-j="${j}" data-col="${escapeHtml(col.k)}"`;
								return col.kind === "check"
									? `<label class="ef-check"><input type="checkbox" ${a}${cv === true ? " checked" : ""}> ${escapeHtml(col.label)}</label>`
									: `<input type="text" ${a} placeholder="${escapeHtml(col.label)}" value="${str(col.kind === "emoji" ? emojiText(cv) : cv)}">`;
							})
							.join(
								"",
							)}<span class="ef-item-tools"><button data-f="${i}" data-j="${j}" data-op="up" title="Move up">↑</button><button data-f="${i}" data-j="${j}" data-op="down" title="Move down">↓</button><button data-f="${i}" data-j="${j}" data-op="del" title="Remove">✕</button></span></div>`,
				)
				.join(
					"",
				)}<button data-f="${i}" data-op="add">+ Add</button></div>`;
		}
	}
}

function drawPopover(): void {
	if (selected == null) return;
	const path = selected;
	const node = get(nodePath(path));
	fields = fieldsFor(path);
	const crumbs = ancestors(path)
		.map((p, i, all) =>
			i === all.length - 1
				? `<b>${escapeHtml(nameOfPart(p))}</b>`
				: `<button data-sel="${escapeHtml(p)}">${escapeHtml(nameOfPart(p))}</button>`,
		)
		.join('<span class="sep">›</span>');
	const spot = placeOf(path);
	const fieldHtml = fields
		.map((f, i) => {
			const c = control(f, i, node);
			const hint = f.hint ? `<small>${escapeHtml(f.hint)}</small>` : "";
			return f.kind === "check"
				? `<label class="ef ef-inline">${c}<span>${escapeHtml(f.label)}</span>${hint}</label>`
				: `<label class="ef"><span>${escapeHtml(f.label)}</span>${c}${hint}</label>`;
		})
		.join("");
	pop.innerHTML = `<div class="ep-head"><nav class="ep-crumbs">${crumbs}</nav><button data-op="close" title="Close (Esc)">✕</button></div>
<div class="ep-fields">${fieldHtml || (/^embeds\//.test(path) ? "" : '<p class="ep-none">Nothing to set here: click what is inside it, or drag parts into it from the palette.</p>')}</div>
${
	spot || path === "content"
		? `<div class="ep-actions"><span class="ep-tip">Drag it to move it</span>${spot ? '<button data-op="dup" title="Duplicate (Ctrl+D)">Duplicate</button>' : ""}<button data-op="delete" class="danger" title="Delete (Del)">Delete</button></div>`
		: ""
}
<details class="ep-json"${/^embeds\//.test(path) ? " open" : ""}><summary>JSON</summary><textarea data-json spellcheck="false" rows="8">${escapeHtml(JSON.stringify(path === "title" || path === "content" ? get(path) : node, null, 2) ?? "")}</textarea><div class="ep-json-error"></div></details>`;
	pop.hidden = false;
	place();
}

/** A change from the popover's controls. */
function onField(
	el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
	final: boolean,
): void {
	if (selected == null) return;
	const i = Number(el.dataset.f);
	const f = fields[i];
	if (!f) return;
	const node = get(nodePath(selected)) as Json;
	let value: unknown;
	const checked = el instanceof HTMLInputElement && el.checked;
	if (f.kind === "list") {
		const list = (get(f.k, node) as Json[] | undefined) ?? [];
		const j = Number(el.dataset.j);
		const col = f.cols!.find((c) => c.k === el.dataset.col)!;
		const item = list[j]!;
		const v =
			col.kind === "check"
				? checked || undefined
				: col.kind === "emoji"
					? parseEmoji(el.value)
					: el.value === "" &&
						  col.k !== "label" &&
						  col.k !== "value" &&
						  col.k !== "media/url"
						? undefined
						: el.value;
		put(item, col.k, v);
		changed(`${selected}:${i}:${j}:${col.k}`, false);
		return;
	}
	switch (f.kind) {
		case "text":
		case "area":
			value =
				el.value === "" &&
				f.k !== "content" &&
				f.k !== "title" &&
				f.k !== "label" &&
				!f.k.endsWith("url")
					? undefined
					: el.value;
			if (f.k === "content" && selected === "" && el.value === "")
				value = undefined;
			break;
		case "number":
			value = el.value === "" ? undefined : Number(el.value);
			break;
		case "emoji":
			value = parseEmoji(el.value);
			break;
		case "check":
			value = f.keep
				? checked
				: f.on
					? checked
						? undefined
						: false
					: checked || undefined;
			if (f.set) value = checked;
			break;
		case "choice":
			value = Number.isNaN(Number(el.value))
				? el.value
				: Number(el.value);
			break;
		case "color": {
			const pick = el.dataset.color;
			value =
				pick === "none"
					? undefined
					: pick !== undefined
						? Number(pick)
						: parseInt(el.value.slice(1), 16);
			// the custom swatch while its picker is open (the popover isn't drawn again)
			if (pick === undefined) {
				el.parentElement!.style.setProperty("--c", el.value);
				for (const sw of pop.querySelectorAll(".swatch.on"))
					sw.classList.remove("on");
				el.parentElement!.classList.add("on");
			}
			break;
		}
	}
	if (f.set) {
		f.set(node, value);
		changed("", true);
		return;
	}
	put(node, f.k, value);
	changed(`${selected}:${i}`, final || f.kind === "choice");
}

/** After an edit: records it, draws the preview, and with `rebuild` the popover. */
function changed(key: string, rebuild: boolean): void {
	commit(key);
	draw(rebuild);
}

function select(path: string | null): void {
	selected = path;
	draw(true);
	if (path != null)
		pop.querySelector<HTMLElement>(
			".ep-fields textarea, .ep-fields input[type=text]",
		)?.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- structure

function listAt(list: string): unknown[] {
	let l = get(list);
	if (!Array.isArray(l)) {
		l = [];
		put(doc, list, l);
	}
	return l as unknown[];
}

/** A click on the palette: inside the selection when it takes it (a container, a
 * section, a row), else after it, else at the end (a button outside a row gets a row of its own). */
function add(item: Item): void {
	const sel = selected ?? "";
	const spot = placeOf(sel);
	const inner = innerList(sel);
	let list: string;
	let index: number;
	if (inner && sel !== "" && accepts(inner, item.type)) {
		list = inner;
		index = -1;
	} else if (spot && accepts(spot.list, item.type)) {
		list = spot.list;
		index = spot.index + 1;
	} else if (accepts("components", item.type)) {
		list = "components";
		index = -1;
	} else {
		toast(`A ${item.name.toLowerCase()} can't go here.`, true);
		return;
	}
	const made = putPart(list, index, item.make());
	selected = pathOf(made) ?? null;
	changed("", true);
	pop.querySelector<HTMLElement>(
		".ep-fields textarea, .ep-fields input[type=text]",
	)?.focus({ preventScroll: true });
}

function move(by: number): void {
	const p = selected == null ? undefined : placeOf(selected);
	if (!p) return;
	const l = listAt(p.list);
	const to = p.index + by;
	if (to < 0 || to >= l.length) return;
	[l[p.index], l[to]] = [l[to], l[p.index]];
	selected = join(p.list, to);
	changed("", true);
}

function duplicate(): void {
	const p = selected == null ? undefined : placeOf(selected);
	if (!p) return;
	const l = listAt(p.list);
	const clone = JSON.parse(JSON.stringify(l[p.index])) as unknown;
	// a copy's custom_ids would clash
	for (const c of allComponents([clone as Component]))
		if (c.custom_id)
			c.custom_id = freshId(c.custom_id.replace(/_\d+$/, ""));
	l.splice(p.index + 1, 0, clone);
	selected = join(p.list, p.index + 1);
	changed("", true);
}

function remove(): void {
	if (selected == null) return;
	const p = placeOf(selected);
	if (p) {
		const l = listAt(p.list);
		l.splice(p.index, 1);
		if (!l.length && p.list === "embeds") delete (doc as MessageDoc).embeds;
		// a row's last button: the row goes too
		if (!l.length && listKind(p.list) === "row") {
			const rowPath = p.list.slice(0, -"/components".length);
			selected = rowPath;
			return remove();
		}
		selected = l.length
			? join(p.list, Math.min(p.index, l.length - 1))
			: parentOf(selected);
	} else if (selected === "content") {
		delete (doc as MessageDoc).content;
		selected = null;
	} else return;
	changed("", true);
}

// ---------------------------------------------------------------- checks

/** What Discord would refuse, or show differently. */
function issues(): string[] {
	const out: string[] = [];
	const all = allComponents(doc.components ?? []);
	if (isModal(doc)) {
		if (!doc.title) out.push("A modal needs a title.");
		if (doc.title.length > 45) out.push("The title is over 45 characters.");
		if (doc.components.length > 5) out.push("A modal has at most 5 parts.");
		if (!doc.custom_id) out.push("The modal has no custom ID.");
	} else {
		const v2 = isV2();
		if (v2 && (doc.content || doc.embeds?.length))
			out.push("A components v2 message can't have content or embeds.");
		if (!v2 && (doc.components ?? []).some((c) => c.type !== C.ROW))
			out.push(
				"Without components v2, a message has only rows of buttons and selects.",
			);
		if (all.length > 40) out.push(`${all.length} components: at most 40.`);
		const chars = all.reduce(
			(n, c) =>
				n + (c.type === C.TEXT_DISPLAY ? (c.content ?? "").length : 0),
			0,
		);
		if (chars > 4000)
			out.push(`${chars} characters of text: at most 4000.`);
		if (
			!v2 &&
			!doc.content &&
			!doc.embeds?.length &&
			!(doc.components ?? []).length
		)
			out.push("The message is empty.");
	}
	for (const c of all) {
		if (c.type === C.ROW) {
			const list = c.components ?? [];
			if (!list.length) out.push("A row is empty.");
			if (list.length > 5) out.push("A row has more than 5 buttons.");
			if (list.some((x) => x.type !== C.BUTTON) && list.length > 1)
				out.push("A select has to be alone in its row.");
		}
		if (c.type === C.CONTAINER && !(c.components ?? []).length)
			out.push("A container is empty: drag something into it.");
		if (c.type === C.SECTION) {
			const n = (c.components ?? []).length;
			if (n < 1 || n > 3) out.push("A section has 1 to 3 texts.");
			if (!c.accessory)
				out.push("A section needs a button or thumbnail beside it.");
		}
		if (c.type === C.BUTTON && !c.url && !c.custom_id)
			out.push(`The button "${c.label ?? ""}" has no custom ID.`);
		if (c.type === C.BUTTON && !c.label && !c.emoji)
			out.push("A button has no label or emoji.");
		if (c.type === C.STRING_SELECT && !(c.options ?? []).length)
			out.push("A select has no options.");
	}
	const ids = all.map((c) => c.custom_id).filter((x) => x);
	const twice = ids.filter((x, i) => ids.indexOf(x) !== i);
	if (twice.length)
		out.push(`Custom IDs used twice: ${[...new Set(twice)].join(", ")}.`);
	return out;
}

function drawIssues(): void {
	const list = issues();
	const el = $("#ed-issues");
	el.className = list.length ? "bad" : "ok";
	el.textContent = list.length
		? `⚠ ${list.length === 1 ? list[0] : `${list.length} problems`}`
		: "✓ Discord would take it";
	el.title = list.join("\n");
}

// ---------------------------------------------------------------- JSON in and out

function json(): string {
	return JSON.stringify(doc, null, 2);
}

function drawJson(): void {
	const t = $<HTMLTextAreaElement>("#ed-json-text");
	if (document.activeElement !== t) t.value = json();
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(message: string, bad = false): void {
	const el = $("#ed-toast");
	el.textContent = message;
	el.className = bad ? "bad" : "";
	el.hidden = false;
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => (el.hidden = true), 2500);
}

function loadText(textIn: string): boolean {
	let raw: unknown;
	try {
		raw = JSON.parse(textIn);
	} catch {
		toast("That isn't JSON.", true);
		return false;
	}
	const shared =
		raw && typeof raw === "object" && "doc" in raw
			? (raw as { doc: unknown; names?: Names })
			: undefined;
	const d = normalise(shared ? shared.doc : raw);
	if (typeof d === "string") {
		toast(d, true);
		return false;
	}
	load(d, shared?.names);
	toast(`Loaded the ${isModal(d) ? "modal" : "message"}.`);
	return true;
}

async function copy(): Promise<void> {
	try {
		await navigator.clipboard.writeText(json());
		toast("Copied the JSON.");
	} catch {
		const t = $<HTMLTextAreaElement>("#ed-json-text");
		$("#ed-json").hidden = false;
		t.select();
		toast("Select-all is done: press Ctrl+C.");
	}
}

async function paste(): Promise<void> {
	try {
		loadText(await navigator.clipboard.readText());
	} catch {
		$("#ed-json").hidden = false;
		$<HTMLTextAreaElement>("#ed-json-text").select();
		toast("Paste the JSON here (Ctrl+V).");
	}
}

// ---------------------------------------------------------------- events

function typing(el: EventTarget | null): boolean {
	return (
		el instanceof HTMLInputElement ||
		el instanceof HTMLTextAreaElement ||
		el instanceof HTMLSelectElement
	);
}

preview.addEventListener(
	"click",
	(ev) => {
		ev.preventDefault();
		ev.stopPropagation();
		const ep = (ev.target as HTMLElement).closest<HTMLElement>(
			"[data-path]",
		);
		select(ep?.dataset.path ?? "");
	},
	true,
);
preview.addEventListener("submit", (ev) => ev.preventDefault(), true);
preview.addEventListener("mouseover", (ev) => {
	for (const h of preview.querySelectorAll(".hov")) h.classList.remove("hov");
	(ev.target as HTMLElement).closest("[data-path]")?.classList.add("hov");
});
preview.addEventListener("mouseleave", () => {
	for (const h of preview.querySelectorAll(".hov")) h.classList.remove("hov");
});

pop.addEventListener("input", (ev) => {
	const el = ev.target as HTMLInputElement;
	if (el.matches("[data-json]")) {
		jsonPart(el as unknown as HTMLTextAreaElement);
		return;
	}
	if (
		el.dataset.f !== undefined &&
		el.type !== "checkbox" &&
		el.tagName !== "SELECT"
	)
		onField(el, false);
});
pop.addEventListener("change", (ev) => {
	const el = ev.target as HTMLInputElement;
	if (el.dataset.f === undefined) return;
	if (
		el.type === "checkbox" ||
		el.tagName === "SELECT" ||
		el.type === "color"
	)
		onField(el, true);
});
pop.addEventListener("click", (ev) => {
	const b = (ev.target as HTMLElement).closest<HTMLElement>("button");
	if (!b) return;
	ev.preventDefault();
	const d = b.dataset;
	if (d.color !== undefined)
		return onField(b as unknown as HTMLInputElement, true);
	if (d.sel !== undefined) return select(d.sel);
	if (d.f !== undefined && d.op)
		return listOp(Number(d.f), d.op, Number(d.j));
	switch (d.op) {
		case "close":
			return select(null);
		case "dup":
			return duplicate();
		case "delete":
			return remove();
	}
});

function listOp(i: number, op: string, j: number): void {
	const f = fields[i];
	if (!f || selected == null) return;
	const node = get(nodePath(selected)) as Json;
	let list = get(f.k, node) as Json[] | undefined;
	if (!list) {
		list = [];
		put(node, f.k, list);
	}
	if (op === "add") list.push(f.blank!());
	else if (op === "del") list.splice(j, 1);
	else {
		const to = op === "up" ? j - 1 : j + 1;
		if (to < 0 || to >= list.length) return;
		[list[j], list[to]] = [list[to]!, list[j]!];
	}
	changed("", true);
}

/** The selection's JSON, edited in the popover. */
function jsonPart(t: HTMLTextAreaElement): void {
	const err = pop.querySelector<HTMLElement>(".ep-json-error")!;
	let value: unknown;
	try {
		value = JSON.parse(t.value);
		err.textContent = "";
	} catch (e) {
		err.textContent = (e as Error).message;
		return;
	}
	if (selected == null) return;
	if (selected === "") {
		const d = normalise(value);
		if (typeof d === "string") {
			err.textContent = d;
			return;
		}
		doc = d;
	} else put(doc, selected, value);
	commit(`${selected}:json`);
	draw(false);
}

$("#ed-json-text").addEventListener("input", (ev) => {
	const t = ev.target as HTMLTextAreaElement;
	const err = $("#ed-json-error");
	try {
		const d = normalise(JSON.parse(t.value));
		if (typeof d === "string") throw new Error(d);
		doc = d;
		err.textContent = "";
		if (selected != null && get(nodePath(selected)) === undefined)
			selected = null;
		commit("json");
		draw(true);
	} catch (e) {
		err.textContent = (e as Error).message;
	}
});

$("#ed-bar").addEventListener("click", (ev) => {
	const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-cmd]");
	if (!b) return;
	command(b.dataset.cmd!);
});
paletteEl.addEventListener("click", (ev) => {
	const t = ev.target as HTMLElement;
	const cmd = t.closest<HTMLElement>("[data-cmd]");
	if (cmd) return command(cmd.dataset.cmd!);
	const it = t.closest<HTMLElement>("[data-item]");
	const item = it && paletteItem(it.dataset.item!);
	if (item) add(item);
});

function command(cmd: string): void {
	switch (cmd) {
		case "new-message":
			return load(sampleMessage());
		case "new-modal":
			return load(sampleModal());
		case "undo":
			return travel(-1);
		case "redo":
			return travel(1);
		case "copy":
			void copy();
			return;
		case "paste":
			void paste();
			return;
		case "json":
			$("#ed-json").hidden = !$("#ed-json").hidden;
			document.body.classList.toggle("with-json", !$("#ed-json").hidden);
			place();
			return;
		case "add-embed": {
			const d = doc as MessageDoc;
			d.embeds = [
				...(d.embeds ?? []),
				{ title: "Title", description: "Text" },
			];
			selected = `embeds/${d.embeds.length - 1}`;
			changed("", true);
			return;
		}
		case "add-content":
			(doc as MessageDoc).content = "Content";
			selected = "content";
			changed("", true);
			pop.querySelector<HTMLElement>("textarea")?.focus();
			return;
	}
}

document.addEventListener("click", (ev) => {
	const t = ev.target as HTMLElement;
	if (
		!t.closest("#ed-pop, #ed-preview, #ed-bar, #ed-palette, #ed-json") &&
		document.contains(t)
	)
		select(null);
});

document.addEventListener("keydown", (ev) => {
	const mod = ev.ctrlKey || ev.metaKey;
	const inField = typing(ev.target);
	if (mod && !inField && ev.key.toLowerCase() === "z") {
		ev.preventDefault();
		travel(ev.shiftKey ? 1 : -1);
		return;
	}
	if (mod && !inField && ev.key.toLowerCase() === "y") {
		ev.preventDefault();
		travel(1);
		return;
	}
	if (selected == null) return;
	if (ev.key === "Escape") {
		ev.preventDefault();
		if (inField) (ev.target as HTMLElement).blur();
		else select(parentOf(selected));
		return;
	}
	if (ev.altKey && (ev.key === "ArrowUp" || ev.key === "ArrowDown")) {
		ev.preventDefault();
		move(ev.key === "ArrowUp" ? -1 : 1);
		return;
	}
	if (mod && ev.key.toLowerCase() === "d") {
		ev.preventDefault();
		duplicate();
		return;
	}
	if (!inField && (ev.key === "Delete" || ev.key === "Backspace")) {
		ev.preventDefault();
		remove();
		return;
	}
	if (!inField && ev.key === "Enter") {
		ev.preventDefault();
		pop.querySelector<HTMLElement>("input, textarea, select")?.focus();
	}
});

document.addEventListener("paste", (ev) => {
	if (typing(ev.target)) return;
	const t = ev.clipboardData?.getData("text") ?? "";
	ev.preventDefault();
	loadText(t);
});
document.addEventListener("copy", (ev) => {
	if (typing(ev.target) || String(window.getSelection() ?? "")) return;
	ev.preventDefault();
	ev.clipboardData?.setData("text/plain", json());
	toast("Copied the JSON.");
});

$("#ed-stage").addEventListener("scroll", () => place());
window.addEventListener("resize", () => place());

// ---------------------------------------------------------------- start

function start(): void {
	const shared = readEditorLink(location.hash);
	let saved: { doc: unknown; names?: Names } | undefined;
	try {
		saved = JSON.parse(
			localStorage.getItem(STORE) ?? "null",
		) as typeof saved;
	} catch {
		saved = undefined;
	}
	const from = shared ?? saved;
	const d = from ? normalise(from.doc) : undefined;
	if (d && typeof d !== "string") doc = d;
	names = from?.names ?? {};
	// a reload keeps the edits (localStorage), not the hash's original
	if (shared) history.replaceState(null, "", location.pathname);
	commit();
	draw();
}

start();
