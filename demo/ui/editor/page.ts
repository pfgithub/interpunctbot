// The components editor (/editor, or `npm run demo -- --editor`): a message or a modal drawn on a canvas
// (canvas.tsx: the demo's HTML for each part, laid out on an SVG and dragged with
// dragology). Click a part to edit it in a popover beside it; drag parts to move them, and
// drag them in from the palette on the left. Parts make what holds them: a button beside a
// text makes a section, a button elsewhere a row, an image a gallery (model.ts).
// The JSON goes in and out by paste and copy (the buttons, or Ctrl+V / Ctrl+C anywhere),
// and by the URL's hash (the demo's "Open in editor"). The last document is kept in
// localStorage.

import { compactText } from "./compact.ts";
import { issues } from "./checks.ts";
import {
	allComponents,
	BOT_NAME,
	COMPONENT as C,
	FLAG,
	type Component,
	type Names,
	type ViewMessage,
} from "../../../sim/flow/view.ts";
import {
	mountCanvas,
	type MountedCanvas,
	type CanvasState,
	type PaletteItem,
} from "./canvas.tsx";
import {
	allKeys,
	createKeys,
	dropSpots,
	find,
	isModal,
	isV2,
	keyAt,
	pathOf as keyPath,
	remove as removePart,
	stripKeys,
	type Doc,
	type Keyed,
	type MessageDoc,
	type ModalDoc,
	type Part,
} from "./model.ts";
import { escapeHtml } from "../markdown.ts";
import {
	DESIGN_PREFIX,
	SLOT_ID,
	SLOTS,
} from "../../../src/bot/framework/design-code.ts";
import { designCode, readDesignCode, readEditorLink } from "../share.ts";
import { control, parseEmoji, type Field } from "./controls.ts";
import { createHistory } from "./history.ts";
import {
	arrayAt,
	child,
	isRecord,
	keys,
	recordAt,
	valueAt,
	type Json,
} from "./paths.ts";
import {
	MAX_CONTENT,
	MAX_LABEL,
	MAX_LAYOUT_TEXT,
	MAX_SELECT_OPTION_TEXT,
	MAX_SELECT_PLACEHOLDER,
	MODAL_LIMITS,
} from "../../../src/bot/framework/limits.ts";

const STORE = "components-editor";

/** What the editor shows and edits: the page's state, in one place. */
type EditorState = {
	/** gives the document's parts their keys */
	keys: ReturnType<typeof createKeys>;
	/** the document's undo history (JSON snapshots) */
	history: ReturnType<typeof createHistory>;
	doc: Doc;
	/** the names of the ids the document mentions (users, roles, channels) */
	names: Names;
	/** the selected part's path ("" the message or modal itself), or null */
	selected: string | null;
	/** the string select whose options show (its key) */
	open: string | null;
	/** palette drops so far (a palette item's key changes after each) */
	drops: number;
	/** the popover's fields, for the part selected */
	fields: Field[];
	/** the canvas, once it has mounted */
	canvas: MountedCanvas | undefined;
	toastTimer: ReturnType<typeof setTimeout> | undefined;
};

/** The page's state as it starts. */
function createEditorState(): EditorState {
	const partKeys = createKeys();
	return {
		keys: partKeys,
		history: createHistory(),
		doc: partKeys.assign(sampleMessage()),
		names: {},
		selected: null,
		open: null,
		drops: 0,
		fields: [],
		canvas: undefined,
		toastTimer: undefined,
	};
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) =>
	document.querySelector<T>(sel)!;
const preview = $("#ed-preview");
const pop = $("#ed-pop");

// ---------------------------------------------------------------- documents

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
function normalise(ed: EditorState, raw: unknown): Doc | string {
	const d = parse(raw);
	return typeof d === "string" ? d : ed.keys.assign(d);
}

/**
 * Pasted JSON as a document. Its parts are taken as they are: the editor shows what Discord
 * would refuse (checks.ts) instead of refusing them here, so the casts below are where
 * pasted JSON becomes the document's types.
 */
function parse(raw: unknown): Doc | string {
	let x = raw;
	if (isRecord(x)) {
		const first: unknown = arrayAt("messages", x)?.[0];
		if (isRecord(first) && "data" in first) x = first.data;
		else if ("type" in x && isRecord(x.data)) x = x.data;
	}
	if (Array.isArray(x)) {
		const list = x as Component[];
		return {
			flags: list.some((c) => c.type !== C.ROW) ? FLAG.V2 : 0,
			components: list,
		};
	}
	if (!isRecord(x)) return "That isn't a message or a modal.";
	const o = x;
	if (typeof o.title === "string")
		return {
			...o,
			title: o.title,
			components: (o.components as Component[]) ?? [],
		};
	if ("components" in o || "content" in o || "embeds" in o) return o;
	return "That isn't a message or a modal: no components, content or title.";
}

// ---------------------------------------------------------------- paths

function get(ed: EditorState, path: string, from: unknown = ed.doc): unknown {
	return valueAt(path, from);
}

/** `v` as a component, if it is one (an object with a numeric type). */
function asComponent(v: unknown): Component | undefined {
	return isRecord(v) && typeof v.type === "number"
		? (v as Component)
		: undefined;
}

/** The component at `path` in the document, if a part is there. */
function componentAt(ed: EditorState, path: string): Component | undefined {
	return asComponent(get(ed, path));
}

/** Sets (or, for undefined, deletes) the value at `path` under `from`, making objects on
 * the way. */
function put(from: unknown, path: string, value: unknown): void {
	const ks = keys(path);
	const last = ks.at(-1);
	if (last === undefined) return;
	let o: unknown = from;
	for (const k of ks.slice(0, -1)) {
		let next = child(o, k);
		if (!isRecord(next) && !Array.isArray(next)) {
			next = {};
			setKey(o, k, next);
		}
		o = next;
	}
	setKey(o, last, value);
}

/** Sets (or, for undefined, deletes) one key of an object or index of a list. */
function setKey(o: unknown, k: string | number, value: unknown): void {
	// a list's emptied slot serialises as null either way
	if (Array.isArray(o) && typeof k === "number") o[k] = value;
	else if (isRecord(o)) {
		if (value === undefined) delete o[k];
		else o[k] = value;
	}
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

function nameOfPart(ed: EditorState, path: string): string {
	if (path === "") return isModal(ed.doc) ? "Modal" : "Message";
	if (path === "title") return "Title";
	if (path === "content") return "Content";
	if (/^embeds\/\d+$/.test(path)) return "Embed";
	if (/\/items\/\d+$/.test(path)) return "Image";
	if (/\/options\/\d+$/.test(path)) return "Option";
	const c = componentAt(ed, path);
	return (c && TYPE_NAMES.get(c.type)) ?? `Type ${c?.type}`;
}

// ---------------------------------------------------------------- templates

function freshId(ed: EditorState, prefix: string): string {
	const used = new Set(
		allComponents(ed.doc.components ?? []).map((c) => c.custom_id),
	);
	if (!used.has(prefix)) return prefix;
	for (let i = 2; ; i++)
		if (!used.has(`${prefix}_${i}`)) return `${prefix}_${i}`;
}

const IMAGE = "https://cdn.discordapp.com/embed/avatars/0.png";
// a design's pictures are posted in Discord first (src/bot/framework/design.ts pictureLink)
const PICTURE_HINT =
	"Post the picture in Discord, then paste its Copy Media Link (on a phone: hold it, Share, Copy Link)";

/** Something the palette adds: dragged in, or clicked. */
type Item = { name: string; make: () => Keyed };

const button = (ed: EditorState): Component => ({
	type: C.BUTTON,
	style: 2,
	label: "Button",
	custom_id: freshId(ed, "button"),
});
const text = (content = "Text"): Component => ({
	type: C.TEXT_DISPLAY,
	content,
});
const stringSelect = (ed: EditorState): Component => ({
	type: C.STRING_SELECT,
	custom_id: freshId(ed, "select"),
	placeholder: "Make a selection",
	options: [
		{ label: "Option 1", value: "1" },
		{ label: "Option 2", value: "2" },
	],
});

/** A modal input of `type`, keeping `old`'s custom_id. */
function input(ed: EditorState, type: number, old?: Component): Component {
	const custom_id = old?.custom_id ?? freshId(ed, "field");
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

const labelled =
	(ed: EditorState, label: string, type: number, style?: number) => () => {
		const c = input(ed, type);
		if (style) c.style = style;
		return { type: C.LABEL, label, component: c };
	};

const row = (...components: Component[]): Component => ({
	type: C.ROW,
	components,
});

/** A new option for the open select, numbered after its options. */
function option(ed: EditorState): Keyed {
	const sel = ed.open ? find(ed.doc, ed.open)?.part : undefined;
	const n = (sel && "options" in sel ? (sel.options?.length ?? 0) : 0) + 1;
	return { label: `Option ${n}`, value: String(n) };
}

const LAYOUT: Item[] = [
	{ name: "Text", make: () => text() },
	{ name: "Container", make: () => ({ type: C.CONTAINER, components: [] }) },
	{
		name: "Separator",
		make: () => ({ type: C.SEPARATOR, divider: true, spacing: 1 }),
	},
];
// a button makes a row of its own (beside a text, a section); an image makes a gallery
// (beside a text, a section's thumbnail)
function INTERACTIVE(ed: EditorState): Item[] {
	return [
		{ name: "Button", make: button.bind(null, ed) },
		{ name: "Select menu", make: () => row(stringSelect(ed)) },
	];
}
const MEDIA: Item[] = [
	{ name: "Image", make: () => ({ media: { url: IMAGE } }) },
	{
		name: "File",
		make: () => ({ type: C.FILE, file: { url: "attachment://file.txt" } }),
	},
];
function OPTIONS(ed: EditorState): Item[] {
	return [{ name: "Option", make: option.bind(null, ed) }];
}
// inter·punct's own parts, for a design code (src/bot/framework/design.ts SLOTS): a row with
// one button the bot swaps for the real thing where it stands, and the member's mention
const BOT_BLOCKS: Item[] = [
	{ name: "Member's mention", make: () => text("{Mention}") },
	...Object.entries(SLOTS).map(([slot, name]) => ({
		name,
		make: () =>
			row({
				type: C.BUTTON,
				style: 2,
				label: name,
				custom_id: SLOT_ID + slot,
			}),
	})),
];
/** A modal field: its name in the palette, its label, its component type and style. */
type FieldTemplate = [
	name: string,
	label: string,
	type: number,
	style?: number,
];
const FIELD_TEMPLATES: FieldTemplate[] = [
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
];
function FIELDS(ed: EditorState): Item[] {
	return FIELD_TEMPLATES.map(([name, label, type, style]) => ({
		name,
		make: labelled(ed, label, type, style),
	}));
}

/** A new part from an item, with keys (`key`: its own). */
function made(ed: EditorState, item: Item, key?: string): Keyed {
	const x = item.make();
	if (key) x._k = key;
	// keyed as a list's only entry: an image or option has no type, but assign walks it the same
	ed.keys.assign({ components: [x as Part] });
	return x;
}

/** The palette's groups for a kind of document: a modal, a legacy message, a layout. */
function paletteGroups(ed: EditorState, doc: Doc): [string, Item[]][] {
	if (isModal(doc))
		return [
			["Fields", FIELDS(ed)],
			["Layout", [LAYOUT[0]!]],
		];
	if (!isV2(doc)) return [["Interactive", INTERACTIVE(ed)]];
	return [
		["Layout", LAYOUT],
		["Interactive", INTERACTIVE(ed)],
		["Media", MEDIA],
		[BOT_NAME, BOT_BLOCKS],
	];
}

/** The palette's groups for the document. */
function palette(ed: EditorState): [string, Item[]][] {
	const groups = paletteGroups(ed, ed.doc);
	const sel = ed.open ? find(ed.doc, ed.open)?.part : undefined;
	if (sel && "type" in sel && sel.type === C.STRING_SELECT)
		groups.push(["Select menu", OPTIONS(ed)]);
	return groups;
}

/** The palette as the canvas shows it (with the message's own parts, without components v2). */
function canvasPalette(ed: EditorState): [string, PaletteItem[]][] {
	const groups: [string, PaletteItem[]][] = palette(ed).map(
		([title, items]) => [
			title,
			items.map((i) => ({
				name: i.name,
				make: (key: string) => made(ed, i, key),
			})),
		],
	);
	if (!isModal(ed.doc) && !isV2(ed.doc))
		groups.push([
			"Message",
			[
				...(ed.doc.content
					? []
					: [{ name: "Content", cmd: "add-content" }]),
				{ name: "Embed", cmd: "add-embed" },
			],
		]);
	return groups;
}

// ---------------------------------------------------------------- history

/** Records the document after a change (`key`: the field typed in, if any). */
function commit(ed: EditorState, key = ""): void {
	// parts from the popover's fields or JSON get keys
	ed.keys.assign(ed.doc);
	if (ed.history.record(JSON.stringify(ed.doc), { key, nowMs: Date.now() }))
		localStorage.setItem(
			STORE,
			JSON.stringify({ doc: ed.doc, names: ed.names }),
		);
}

function travel(ed: EditorState, by: number): void {
	const state = ed.history.travel(by);
	if (state === undefined) return;
	const doc = parse(JSON.parse(state));
	// the history holds only documents the editor showed
	if (typeof doc === "string") return;
	ed.doc = doc;
	if (ed.selected != null && get(ed, nodePath(ed.selected)) === undefined)
		ed.selected = null;
	localStorage.setItem(
		STORE,
		JSON.stringify({ doc: ed.doc, names: ed.names }),
	);
	draw(ed, { rebuild: true });
}

/** A document as the editor saves and shares it, with the names its mentions show. */
type SavedDoc = { doc: unknown; names?: Names };

/** `raw` as a saved document, if it is one (its `doc` is checked when it is loaded). */
function savedDoc(raw: unknown): SavedDoc | undefined {
	if (!isRecord(raw) || !("doc" in raw)) return undefined;
	// names only label mentions: a wrong shape shows raw ids, nothing worse
	return isRecord(raw.names)
		? { doc: raw.doc, names: raw.names as Names }
		: { doc: raw.doc };
}

function load(ed: EditorState, d: Doc, more: Names = {}): void {
	ed.doc = d;
	ed.names = { ...ed.names, ...more };
	ed.selected = null;
	ed.history.breakStep();
	commit(ed);
	draw(ed, { rebuild: true });
}

// ---------------------------------------------------------------- drawing

function viewMessage(d: MessageDoc): ViewMessage {
	return {
		id: "editor",
		channelId: "editor",
		author: { id: "bot", name: BOT_NAME, bot: true },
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

function byKind(ed: EditorState, kind: string): string[] {
	return Object.values(ed.names)
		.filter((n) => n.kind === kind)
		.map((n) => n.name);
}

/** The canvas's key for a path (the content, the title and embeds have their own). */
function canvasKey(ed: EditorState, path: string | null): string | null {
	if (path == null) return null;
	if (path === "" || path === "content" || path === "title") return path;
	if (/^embeds\/\d+$/.test(path)) return path.replace("/", "-");
	return keyAt(ed.doc, path) ?? null;
}

/** The path of a part the canvas names by key. */
function pathFor(ed: EditorState, key: string): string | null {
	if (key === "" || key === "content" || key === "title") return key;
	if (/^embeds-\d+$/.test(key)) return key.replace("-", "/");
	return keyPath(ed.doc, key) ?? null;
}

function canvasState(ed: EditorState): CanvasState {
	// a select that went (an undo, a delete) shows no options
	if (ed.open && !find(ed.doc, ed.open)) ed.open = null;
	return {
		doc: ed.doc,
		sel: canvasKey(ed, ed.selected),
		open: ed.open,
		drops: ed.drops,
	};
}

/** Draws the canvas (and, with `rebuild`, the popover's fields). */
function draw(
	ed: EditorState,
	{ rebuild = false }: { rebuild?: boolean } = {},
): void {
	ed.canvas ??= mountCanvas(preview, {
		ctx: { names: ed.names, me: "me" },
		entities: {
			users: byKind(ed, "user"),
			roles: byKind(ed, "role"),
			channels: byKind(ed, "channel"),
			names: {},
		},
		message: (d) => viewMessage(d),
		palette: () => canvasPalette(ed),
		click: (key) => clickPart(ed, key),
		add: (item) => {
			if (item.cmd) {
				command(ed, item.cmd);
				return;
			}
			const it = palette(ed)
				.flatMap(([, items]) => items)
				.find((i) => i.name === item.name);
			if (it) add(ed, it);
		},
		dragStart: () => select(ed, null),
		dropped: (s, key) => {
			ed.drops = s.drops;
			// what was dragged is selected where it landed (or where it was)
			const moved = s.doc !== ed.doc;
			ed.doc = s.doc;
			ed.selected = key && find(ed.doc, key) ? pathFor(ed, key) : null;
			if (moved) changed(ed, "", { rebuild: true });
			else draw(ed, { rebuild: true });
		},
	});
	ed.canvas.render(canvasState(ed));
	drawIssues(ed);
	drawJson(ed);
	if (ed.selected == null) {
		pop.hidden = true;
		return;
	}
	if (rebuild || pop.hidden) drawPopover(ed);
	// after the canvas has drawn
	requestAnimationFrame(place.bind(null, ed));
}

/** A click on the canvas: selects the part; a string select's options show or hide. */
function clickPart(ed: EditorState, key: string): void {
	const part = key ? find(ed.doc, key)?.part : undefined;
	const isOption = !!part && !("type" in part) && !("media" in part);
	if (part && "type" in part && part.type === C.STRING_SELECT)
		ed.open = ed.open === key ? null : key;
	else if (!isOption) ed.open = null;
	select(ed, pathFor(ed, key));
}

/** The element drawn for a part. */
function target(ed: EditorState, path: string): Element | null {
	const key = canvasKey(ed, path);
	if (key === "")
		return (
			preview.querySelector("[id=frame-msg], [id=frame-modal]") ??
			preview.querySelector("svg")
		);
	return key ? preview.querySelector(`[id="${CSS.escape(key)}"]`) : null;
}

function box(ed: EditorState, path: string): DOMRect | undefined {
	return target(ed, path)?.getBoundingClientRect();
}

/** Puts the popover beside the preview, level with the selection (below it when the
 * window is too narrow). */
function place(ed: EditorState): void {
	if (ed.selected == null || pop.hidden) return;
	const r = box(ed, ed.selected);
	if (!r) return;
	const area =
		preview.querySelector("svg")?.getBoundingClientRect() ??
		preview.getBoundingClientRect();
	const w = pop.offsetWidth;
	// no room beside the preview: a sheet along the bottom of the window
	const docked = area.right + 16 + 360 > window.innerWidth - 8;
	pop.classList.toggle("docked", docked);
	document.body.classList.toggle("pop-docked", docked);
	if (docked) {
		pop.style.left = "";
		pop.style.top = "";
		if (r.bottom > window.innerHeight - pop.offsetHeight || r.top < 56)
			target(ed, ed.selected)?.scrollIntoView({
				block: "nearest",
			});
		return;
	}
	const h = pop.offsetHeight;
	pop.style.left = `${Math.min(area.right + 16, window.innerWidth - w - 8)}px`;
	pop.style.top = `${Math.max(56, Math.min(r.top, window.innerHeight - h - 8))}px`;
}

// ---------------------------------------------------------------- fields

const STYLES: [number, string][] = [
	[1, "Primary"],
	[2, "Secondary"],
	[3, "Success"],
	[4, "Danger"],
	[5, "Link"],
];

function buttonFields(ed: EditorState, c: Component): Field[] {
	return [
		{ k: "label", label: "Label", kind: "text", max: MAX_LABEL },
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
					node.custom_id ??= freshId(ed, "button");
				}
			},
		},
		c.style === 5
			? { k: "url", label: "URL", kind: "text" }
			: { k: "custom_id", label: "Custom ID", kind: "text" },
		{ k: "disabled", label: "Disabled", kind: "check" },
	];
}

const OPTION_COLS: Extract<Field, { kind: "list" }>["cols"] = [
	{ k: "label", label: "Label", kind: "text" },
	{ k: "value", label: "Value", kind: "text" },
	{ k: "description", label: "Description", kind: "text" },
	{ k: "emoji", label: "Emoji", kind: "emoji" },
	{ k: "default", label: "Default", kind: "check" },
];

function optionsField(ed: EditorState, pre = ""): Field {
	return {
		k: pre + "options",
		label: "Options",
		kind: "list",
		cols: OPTION_COLS,
		blank: () => {
			const n =
				(arrayAt(pre + "options", get(ed, nodePath(ed.selected ?? "")))
					?.length ?? 0) + 1;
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

function selectFields(
	ed: EditorState,
	c: Component,
	{ pre = "", modal = false }: { pre?: string; modal?: boolean } = {},
): Field[] {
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
								node.options ??= stringSelect(ed).options;
							else delete node.options;
						},
					} satisfies Field,
				]),
		{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
		{
			k: pre + "placeholder",
			label: "Placeholder",
			kind: "text",
			max: MAX_SELECT_PLACEHOLDER,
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
		// a message's options are on the canvas (click the select to show them)
		...(c.type === C.STRING_SELECT && modal ? [optionsField(ed, pre)] : []),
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
function inputFields(ed: EditorState, c: Component, pre: string): Field[] {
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
			return selectFields(ed, c, { pre, modal: true });
		case C.RADIO_GROUP:
		case C.CHECKBOX_GROUP:
			return [
				{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
				req,
				optionsField(ed, pre),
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
			const flags =
				(typeof node.flags === "number" ? node.flags : 0) & ~bit;
			node.flags = v ? flags | bit : flags;
		},
	};
}

/** The fields a selection edits. */
function fieldsFor(ed: EditorState, path: string): Field[] {
	if (path === "content")
		return [
			{ k: "content", label: "Content", kind: "area", max: MAX_CONTENT },
		];
	if (path === "title" || (path === "" && isModal(ed.doc)))
		return [
			{
				k: "title",
				label: "Title",
				kind: "text",
				max: MODAL_LIMITS.title,
			},
			{ k: "custom_id", label: "Custom ID", kind: "text" },
		];
	if (path === "") return messageFields(ed);
	if (/^embeds\/\d+$/.test(path)) return [];
	if (/\/items\/\d+$/.test(path)) return imageFields();
	if (/\/options\/\d+$/.test(path))
		return [
			{
				k: "label",
				label: "Label",
				kind: "text",
				max: MAX_SELECT_OPTION_TEXT,
			},
			{
				k: "value",
				label: "Value",
				kind: "text",
				max: MAX_SELECT_OPTION_TEXT,
			},
			{
				k: "description",
				label: "Description",
				kind: "text",
				max: MAX_SELECT_OPTION_TEXT,
			},
			{ k: "emoji", label: "Emoji", kind: "emoji" },
			{ k: "default", label: "Selected by default", kind: "check" },
		];
	const c = componentAt(ed, path);
	return c ? (COMPONENT_FIELDS(ed).get(c.type)?.(c) ?? []) : [];
}

/** The message's own fields: its content (not in a layout) and its flags. */
function messageFields(ed: EditorState): Field[] {
	return [
		...(isV2(ed.doc)
			? []
			: [
					{
						k: "content",
						label: "Content",
						kind: "area",
						max: MAX_CONTENT,
					} satisfies Field,
				]),
		{
			...flag(
				FLAG.V2,
				"Components v2",
				"Layouts: text, sections, containers. No content or embeds.",
			),
			set: (_node, v) => {
				// the message itself is selected: its flags are the document's
				if (isModal(ed.doc)) return;
				const d = ed.doc;
				d.flags = v
					? (d.flags ?? 0) | FLAG.V2
					: (d.flags ?? 0) & ~FLAG.V2;
				// the content becomes the first text, and back
				if (v && d.content) {
					d.components = [text(d.content), ...(d.components ?? [])];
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
}

/** A gallery image's or a thumbnail's fields. */
function imageFields(): Field[] {
	return [
		{
			k: "media/url",
			label: "Image URL",
			kind: "text",
			hint: PICTURE_HINT,
		},
		{ k: "description", label: "Alt text", kind: "text" },
		{ k: "spoiler", label: "Spoiler", kind: "check" },
	];
}

/** Each component type's fields; a type without an entry has none. */
function COMPONENT_FIELDS(ed: EditorState) {
	return new Map<number, (c: Component) => Field[]>([
		[
			C.TEXT_DISPLAY,
			() => [
				{
					k: "content",
					label: "Text",
					kind: "area",
					max: MAX_LAYOUT_TEXT,
					hint: "Markdown: **bold**, # heading, -# small, [link](https://…), <@id>, <#id>",
				},
			],
		],
		[C.BUTTON, buttonFields.bind(null, ed)],
		...[
			C.STRING_SELECT,
			C.USER_SELECT,
			C.ROLE_SELECT,
			C.MENTIONABLE_SELECT,
			C.CHANNEL_SELECT,
		].map((t): [number, (c: Component) => Field[]] => [
			t,
			(c) => selectFields(ed, c),
		]),
		[
			C.TEXT_INPUT,
			(c) => [
				{
					k: "label",
					label: "Label",
					kind: "text",
					max: MODAL_LIMITS.label,
				},
				...inputFields(ed, c, ""),
			],
		],
		[
			C.SECTION,
			() => [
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
								: button(ed);
					},
				},
			],
		],
		[C.THUMBNAIL, imageFields],
		[
			C.FILE,
			() => [
				{
					k: "file/url",
					label: "File",
					kind: "text",
					hint: "attachment://name of an attached file",
				},
				{ k: "spoiler", label: "Spoiler", kind: "check" },
			],
		],
		[
			C.SEPARATOR,
			() => [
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
			],
		],
		[
			C.CONTAINER,
			() => [
				{ k: "accent_color", label: "Accent", kind: "color" },
				{ k: "spoiler", label: "Spoiler", kind: "check" },
			],
		],
		[
			C.LABEL,
			(c) => [
				{
					k: "label",
					label: "Label",
					kind: "text",
					max: MODAL_LIMITS.label,
				},
				{
					k: "description",
					label: "Description",
					kind: "text",
					max: MODAL_LIMITS.description,
				},
				{
					k: "component/type",
					label: "Input",
					kind: "choice",
					choices: INPUT_TYPES,
					set: (node, v) => {
						if (typeof v !== "number") return;
						node.component = input(
							ed,
							v,
							asComponent(node.component),
						);
					},
				},
				...inputFields(
					ed,
					c.component ?? { type: C.TEXT_INPUT },
					"component/",
				),
			],
		],
	]);
}

// ---------------------------------------------------------------- the popover

function drawPopover(ed: EditorState): void {
	if (ed.selected == null) return;
	const path = ed.selected;
	const node = get(ed, nodePath(path));
	ed.fields = fieldsFor(ed, path);
	const crumbs = ancestors(path)
		.map((p, i, all) =>
			i === all.length - 1
				? `<b>${escapeHtml(nameOfPart(ed, p))}</b>`
				: `<button data-sel="${escapeHtml(p)}">${escapeHtml(nameOfPart(ed, p))}</button>`,
		)
		.join('<span class="sep">›</span>');
	const spot = placeOf(path);
	const fieldHtml = ed.fields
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
<details class="ep-json"${/^embeds\//.test(path) ? " open" : ""}><summary>JSON</summary><textarea data-json spellcheck="false" rows="8">${escapeHtml(JSON.stringify(stripKeys(path === "title" || path === "content" ? get(ed, path) : node), null, 2) ?? "")}</textarea><div class="ep-json-error"></div></details>`;
	pop.hidden = false;
	place(ed);
}

/** What a popover control holds: its text, whether it's ticked, and a swatch's colour. */
type Read = { value: string; checked: boolean; color: string | undefined };
type FieldOf<K extends Field["kind"]> = Extract<Field, { kind: K }>;

/** A list item's column, from its control. */
function listItemValue(col: FieldOf<"list">["cols"][number], read: Read) {
	if (col.kind === "check") return read.checked || undefined;
	if (col.kind === "emoji") return parseEmoji(read.value);
	return read.value === "" &&
		col.k !== "label" &&
		col.k !== "value" &&
		col.k !== "media/url"
		? undefined
		: read.value;
}

/** A change to one column of one item of a list field. */
function onListField(
	ed: EditorState,
	f: FieldOf<"list">,
	i: number,
	el: HTMLElement,
	node: Json,
	read: Read,
): void {
	const list = arrayAt(f.k, node) ?? [];
	const j = Number(el.dataset.j);
	const col = f.cols.find((c) => c.k === el.dataset.col)!;
	const item = list[j]!;
	put(item, col.k, listItemValue(col, read));
	changed(ed, `${ed.selected}:${i}:${j}:${col.k}`);
}

/** A text field's value: missing when cleared, but for the keys Discord needs. */
function textValue(ed: EditorState, f: Field, read: Read): unknown {
	if (f.k === "content" && ed.selected === "" && read.value === "")
		return undefined;
	return read.value === "" &&
		f.k !== "content" &&
		f.k !== "title" &&
		f.k !== "label" &&
		!f.k.endsWith("url")
		? undefined
		: read.value;
}

function checkValue(f: FieldOf<"check">, { checked }: Read): unknown {
	if (f.set) return checked;
	if (f.keep) return checked;
	if (f.on) return checked ? undefined : false;
	return checked || undefined;
}

/** A swatch's colour, none, or the custom picker's. */
function colorValue(_f: Field, { value, color }: Read): unknown {
	if (color === "none") return undefined;
	if (color !== undefined) return Number(color);
	return parseInt(value.slice(1), 16);
}

/** Each kind of field's value, from its control (a list's is per item: onListField). */
function FIELD_VALUES(ed: EditorState): {
	[K in Exclude<Field["kind"], "list">]: (
		f: FieldOf<K>,
		read: Read,
	) => unknown;
} {
	return {
		text: textValue.bind(null, ed),
		area: textValue.bind(null, ed),
		number: (_f, { value }) => (value === "" ? undefined : Number(value)),
		emoji: (_f, { value }) => parseEmoji(value),
		check: checkValue,
		choice: (_f, { value }) =>
			Number.isNaN(Number(value)) ? value : Number(value),
		color: colorValue,
	};
}

/** A field's value from its control, by its kind's reader in FIELD_VALUES. */
function fieldValue(
	ed: EditorState,
	f: Exclude<Field, { kind: "list" }>,
	read: Read,
): unknown {
	// TypeScript can't tie FIELD_VALUES[f.kind] to f's own kind
	const reader = FIELD_VALUES(ed)[f.kind] as (
		f: Field,
		read: Read,
	) => unknown;
	return reader(f, read);
}

/** The custom swatch while its picker is open (the popover isn't drawn again). */
function showCustomColor(
	ed: EditorState,
	el: HTMLElement & { value: string },
): void {
	el.parentElement!.style.setProperty("--c", el.value);
	for (const sw of pop.querySelectorAll(".swatch.on"))
		sw.classList.remove("on");
	el.parentElement!.classList.add("on");
}

/** A change from the popover's controls. */
/** A popover control that edits a field: an input, a text box, a select or a swatch. */
type FieldElement =
	| HTMLInputElement
	| HTMLTextAreaElement
	| HTMLSelectElement
	| HTMLButtonElement;

/** The field control an event came from, if it came from one. */
function fieldElement(t: EventTarget | null): FieldElement | undefined {
	return t instanceof HTMLInputElement ||
		t instanceof HTMLTextAreaElement ||
		t instanceof HTMLSelectElement ||
		t instanceof HTMLButtonElement
		? t
		: undefined;
}

/** A popover field changed: `final` when its edit is done (the field lost focus). */
function onField(
	ed: EditorState,
	el: FieldElement,
	{ final }: { final: boolean },
): void {
	if (ed.selected == null) return;
	const i = Number(el.dataset.f);
	const f = ed.fields[i];
	if (!f) return;
	const node = recordAt(nodePath(ed.selected), ed.doc);
	if (!node) return;
	const read: Read = {
		value: el.value,
		checked: el instanceof HTMLInputElement && el.checked,
		color: el.dataset.color,
	};
	if (f.kind === "list") return onListField(ed, f, i, el, node, read);
	const value = fieldValue(ed, f, read);
	if (f.kind === "color" && read.color === undefined) showCustomColor(ed, el);
	if (f.set) {
		f.set(node, value);
		changed(ed, "", { rebuild: true });
		return;
	}
	put(node, f.k, value);
	changed(ed, `${ed.selected}:${i}`, {
		rebuild: final || f.kind === "choice",
	});
}

/** After an edit: records it, draws the preview, and with `rebuild` the popover. */
function changed(
	ed: EditorState,
	key: string,
	{ rebuild = false }: { rebuild?: boolean } = {},
): void {
	commit(ed, key);
	draw(ed, { rebuild });
}

function select(ed: EditorState, path: string | null): void {
	ed.selected = path;
	draw(ed, { rebuild: true });
	if (path != null)
		pop.querySelector<HTMLElement>(
			".ep-fields textarea, .ep-fields input[type=text]",
		)?.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- structure

function listAt(ed: EditorState, list: string): unknown[] {
	const l = arrayAt(list, ed.doc);
	if (l) return l;
	const fresh: unknown[] = [];
	put(ed.doc, list, fresh);
	return fresh;
}

/**
 * A click on the palette: the part goes where a drag could take it, preferring the end of
 * the selection (a container, a row, a gallery), then just after the selection, then the
 * end of the message or modal.
 */
function add(ed: EditorState, item: Item): void {
	const x = made(ed, item);
	const spots = dropSpots(ed.doc, x, ed.open);
	if (!spots.length) {
		toast(ed, `A ${item.name.toLowerCase()} can't go here.`, { bad: true });
		return;
	}
	const old = allKeys(ed.doc);
	const sel = ed.selected ? keyAt(ed.doc, ed.selected) : undefined;
	const score = (d: Doc): number => {
		const at = find(d, x._k!)!;
		// what was made to hold it (a row, a gallery, a section) is what was added
		const block =
			at.owner && !old.has(at.owner._k!) ? find(d, at.owner._k!)! : at;
		const len = arrayAt(block.field, block.owner ?? d)?.length ?? 0;
		if (sel && block.owner?._k === sel && block.index === len - 1) return 3;
		const sp = sel ? find(d, sel) : undefined;
		if (
			sp &&
			sp.owner?._k === block.owner?._k &&
			sp.field === block.field &&
			block.index === sp.index + 1
		)
			return 2;
		if (!block.owner && block.index === len - 1) return 1;
		return 0;
	};
	let best = spots[0]!;
	for (const d of spots) if (score(d) > score(best)) best = d;
	ed.doc = best;
	ed.selected = keyPath(ed.doc, x._k!) ?? null;
	changed(ed, "", { rebuild: true });
	pop.querySelector<HTMLElement>(
		".ep-fields textarea, .ep-fields input[type=text]",
	)?.focus({ preventScroll: true });
}

function move(ed: EditorState, by: number): void {
	const p = ed.selected == null ? undefined : placeOf(ed.selected);
	if (!p) return;
	const l = listAt(ed, p.list);
	const to = p.index + by;
	if (to < 0 || to >= l.length) return;
	[l[p.index], l[to]] = [l[to], l[p.index]];
	ed.selected = join(p.list, to);
	changed(ed, "", { rebuild: true });
}

function duplicate(ed: EditorState): void {
	const p = ed.selected == null ? undefined : placeOf(ed.selected);
	if (!p) return;
	const l = listAt(ed, p.list);
	const original = l[p.index];
	if (!isRecord(original)) return;
	const clone = stripKeys(original);
	const part = asComponent(clone);
	// a copy's custom_ids would clash
	if (part)
		for (const c of allComponents([part]))
			if (c.custom_id)
				c.custom_id = freshId(ed, c.custom_id.replace(/_\d+$/, ""));
	l.splice(p.index + 1, 0, clone);
	ed.selected = join(p.list, p.index + 1);
	changed(ed, "", { rebuild: true });
}

/** Deletes the selection: what held it stays valid (model.ts, `remove`). */
function remove(ed: EditorState): void {
	if (ed.selected == null) return;
	const path = ed.selected;
	// a message's content and embeds (a modal has neither)
	const message = isModal(ed.doc) ? undefined : ed.doc;
	if (message && path === "content") {
		delete message.content;
		ed.selected = null;
	} else if (message && /^embeds\/\d+$/.test(path)) {
		const l = listAt(ed, "embeds");
		l.splice(Number(path.split("/")[1]), 1);
		if (!l.length) delete message.embeds;
		ed.selected = null;
	} else {
		const key = keyAt(ed.doc, path);
		if (!key || !removePart(ed.doc, key)) return;
		// what slid into its place, else what held it
		const parent = parentOf(path);
		if (get(ed, path) !== undefined) ed.selected = path;
		else if (parent != null && get(ed, nodePath(parent)) !== undefined)
			ed.selected = parent;
		else ed.selected = null;
	}
	changed(ed, "", { rebuild: true });
}

// ---------------------------------------------------------------- checks

function drawIssues(ed: EditorState): void {
	const list = issues(ed.doc);
	const el = $("#ed-issues");
	el.className = list.length ? "bad" : "ok";
	el.textContent = list.length
		? `⚠ ${list.length === 1 ? list[0] : `${list.length} problems`}`
		: "✓ Discord would take it";
	el.title = list.join("\n");
}

// ---------------------------------------------------------------- JSON in and out

function json(ed: EditorState): string {
	return JSON.stringify(stripKeys(ed.doc), null, 2);
}

function drawJson(ed: EditorState): void {
	const t = $<HTMLTextAreaElement>("#ed-json-text");
	if (document.activeElement !== t) t.value = json(ed);
}

function toast(
	ed: EditorState,
	message: string,
	{ bad = false }: { bad?: boolean } = {},
): void {
	const el = $("#ed-toast");
	el.textContent = message;
	el.className = bad ? "bad" : "";
	el.hidden = false;
	clearTimeout(ed.toastTimer);
	ed.toastTimer = setTimeout(() => (el.hidden = true), 2500);
}

function loadText(ed: EditorState, textIn: string): boolean {
	let raw: unknown;
	try {
		raw = JSON.parse(textIn);
	} catch {
		toast(ed, "That isn't JSON.", { bad: true });
		return false;
	}
	const shared = savedDoc(raw);
	const d = normalise(ed, shared ? shared.doc : raw);
	if (typeof d === "string") {
		toast(ed, d, { bad: true });
		return false;
	}
	load(ed, d, shared?.names);
	toast(ed, `Loaded the ${isModal(d) ? "modal" : "message"}.`);
	return true;
}

async function copy(
	ed: EditorState,
	{ short = false }: { short?: boolean } = {},
): Promise<void> {
	try {
		await navigator.clipboard.writeText(
			short ? compactText(stripKeys(ed.doc)) : json(ed),
		);
		toast(ed, short ? "Copied a short version." : "Copied the JSON.");
	} catch {
		const t = $<HTMLTextAreaElement>("#ed-json-text");
		$("#ed-json").hidden = false;
		t.select();
		toast(ed, "Select-all is done: press Ctrl+C.");
	}
}

/** The design code to paste in Discord (a components v2 message only). */
async function copyDesign(ed: EditorState): Promise<void> {
	const doc = ed.doc;
	if (isModal(doc) || !isV2(doc)) {
		toast(ed, "Only a components v2 message can be a design.", {
			bad: true,
		});
		return;
	}
	const components = stripKeys(doc).components;
	const code = await designCode(components ?? []);
	try {
		await navigator.clipboard.writeText(code);
		toast(ed, "Copied the design code: paste it in Discord.");
	} catch {
		const t = $<HTMLTextAreaElement>("#ed-json-text");
		$("#ed-json").hidden = false;
		t.value = code;
		t.select();
		toast(ed, "Select-all is done: press Ctrl+C.");
	}
}

async function paste(ed: EditorState): Promise<void> {
	try {
		loadText(ed, await navigator.clipboard.readText());
	} catch {
		$("#ed-json").hidden = false;
		$<HTMLTextAreaElement>("#ed-json-text").select();
		toast(ed, "Paste the JSON here (Ctrl+V).");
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

function listOp(ed: EditorState, i: number, op: string, j: number): void {
	const f = ed.fields[i];
	// the buttons that change a list are only on list fields
	if (f?.kind !== "list" || ed.selected == null) return;
	const node = recordAt(nodePath(ed.selected), ed.doc);
	if (!node) return;
	let list = arrayAt(f.k, node);
	if (!list) {
		list = [];
		put(node, f.k, list);
	}
	if (op === "add") list.push(f.blank());
	else if (op === "del") list.splice(j, 1);
	else {
		const to = op === "up" ? j - 1 : j + 1;
		if (to < 0 || to >= list.length) return;
		[list[j], list[to]] = [list[to]!, list[j]!];
	}
	changed(ed, "", { rebuild: true });
}

/** The selection's JSON, edited in the popover. */
function jsonPart(ed: EditorState, t: HTMLTextAreaElement): void {
	const err = pop.querySelector<HTMLElement>(".ep-json-error")!;
	let value: unknown;
	try {
		value = JSON.parse(t.value);
		err.textContent = "";
	} catch (e) {
		err.textContent = e instanceof Error ? e.message : String(e);
		return;
	}
	if (ed.selected == null) return;
	if (ed.selected === "") {
		const d = normalise(ed, value);
		if (typeof d === "string") {
			err.textContent = d;
			return;
		}
		ed.doc = d;
	} else put(ed.doc, ed.selected, value);
	commit(ed, `${ed.selected}:json`);
	draw(ed);
}

const jsonText = $<HTMLTextAreaElement>("#ed-json-text");
function command(ed: EditorState, cmd: string): void {
	switch (cmd) {
		case "new-message":
			return load(ed, sampleMessage());
		case "new-modal":
			return load(ed, sampleModal());
		case "undo":
			return travel(ed, -1);
		case "redo":
			return travel(ed, 1);
		case "copy":
			void copy(ed);
			return;
		case "copy-short":
			void copy(ed, { short: true });
			return;
		case "copy-design":
			void copyDesign(ed);
			return;
		case "paste":
			void paste(ed);
			return;
		case "json":
			$("#ed-json").hidden = !$("#ed-json").hidden;
			document.body.classList.toggle("with-json", !$("#ed-json").hidden);
			place(ed);
			return;
		case "add-embed": {
			const d = ed.doc;
			if (isModal(d)) return;
			d.embeds = [
				...(d.embeds ?? []),
				{ title: "Title", description: "Text" },
			];
			ed.selected = `embeds/${d.embeds.length - 1}`;
			changed(ed, "", { rebuild: true });
			return;
		}
		case "add-content":
			if (isModal(ed.doc)) return;
			ed.doc.content = "Content";
			ed.selected = "content";
			changed(ed, "", { rebuild: true });
			pop.querySelector<HTMLElement>("textarea")?.focus();
			return;
	}
}

// ---------------------------------------------------------------- start

/** A design code in the hash (from inter·punct's Edit forms): that message, as a design. */
async function openDesign(ed: EditorState): Promise<boolean> {
	const components = await readDesignCode(location.hash);
	if (!components) return false;
	const d = normalise(ed, { flags: FLAG.V2, components });
	if (typeof d === "string") return false;
	history.replaceState(null, "", location.pathname);
	load(ed, d);
	toast(
		ed,
		"Opened the design from Discord. Copy design code when it's done.",
	);
	return true;
}

function start(ed: EditorState): void {
	if (location.hash.startsWith(`#${DESIGN_PREFIX}`)) {
		void openDesign(ed).then((ok) => {
			if (!ok) toast(ed, "That design link is cut short.", { bad: true });
		});
		draw(ed);
		return;
	}
	const shared = readEditorLink(location.hash);
	let saved: SavedDoc | undefined;
	try {
		saved = savedDoc(JSON.parse(localStorage.getItem(STORE) ?? "null"));
	} catch {
		saved = undefined;
	}
	const from = shared ?? saved;
	const d = from ? normalise(ed, from.doc) : undefined;
	if (d && typeof d !== "string") ed.doc = d;
	ed.names = from?.names ?? {};
	// a reload keeps the edits (localStorage), not the hash's original
	if (shared) history.replaceState(null, "", location.pathname);
	commit(ed);
	draw(ed);
}

/** Runs the page on `ed`, its state. */
function startEditor(ed: EditorState): void {
	const dropSpotsBox = $<HTMLInputElement>("#ed-drop-spots");
	dropSpotsBox.addEventListener("change", () => {
		ed.canvas?.showDropSpots(dropSpotsBox.checked);
	});

	// a click on the canvas that isn't on the message or a part: nothing is selected
	preview.addEventListener("click", () => {
		ed.open = null;
		select(ed, null);
	});

	pop.addEventListener("input", (ev) => {
		const el = fieldElement(ev.target);
		if (!el) return;
		if (el instanceof HTMLTextAreaElement && el.matches("[data-json]")) {
			jsonPart(ed, el);
			return;
		}
		if (
			el.dataset.f !== undefined &&
			el.type !== "checkbox" &&
			!(el instanceof HTMLSelectElement)
		)
			onField(ed, el, { final: false });
	});
	pop.addEventListener("change", (ev) => {
		const el = fieldElement(ev.target);
		if (el?.dataset.f === undefined) return;
		if (
			el.type === "checkbox" ||
			el instanceof HTMLSelectElement ||
			el.type === "color"
		)
			onField(ed, el, { final: true });
	});
	pop.addEventListener("click", (ev) => {
		const b =
			ev.target instanceof Element ? ev.target.closest("button") : null;
		if (!b) return;
		ev.preventDefault();
		const d = b.dataset;
		// a colour swatch
		if (d.color !== undefined) return onField(ed, b, { final: true });
		if (d.sel !== undefined) return select(ed, d.sel);
		if (d.f !== undefined && d.op)
			return listOp(ed, Number(d.f), d.op, Number(d.j));
		switch (d.op) {
			case "close":
				return select(ed, null);
			case "dup":
				return duplicate(ed);
			case "delete":
				return remove(ed);
		}
	});
	jsonText.addEventListener("input", () => {
		const t = jsonText;
		const err = $("#ed-json-error");
		try {
			const d = normalise(ed, JSON.parse(t.value));
			if (typeof d === "string") throw new Error(d);
			ed.doc = d;
			err.textContent = "";
			if (
				ed.selected != null &&
				get(ed, nodePath(ed.selected)) === undefined
			)
				ed.selected = null;
			commit(ed, "json");
			draw(ed, { rebuild: true });
		} catch (e) {
			err.textContent = e instanceof Error ? e.message : String(e);
		}
	});

	$("#ed-bar").addEventListener("click", (ev) => {
		const b =
			ev.target instanceof Element
				? ev.target.closest<HTMLElement>("[data-cmd]")
				: null;
		if (!b?.dataset.cmd) return;
		command(ed, b.dataset.cmd);
	});

	document.addEventListener("click", (ev) => {
		const t = ev.target;
		if (!(t instanceof Element)) return;
		if (
			!t.closest(
				"#ed-pop, #ed-preview, #ed-bar, #ed-palette, #ed-json",
			) &&
			document.contains(t)
		)
			select(ed, null);
	});

	document.addEventListener("keydown", (ev) => {
		const mod = ev.ctrlKey || ev.metaKey;
		const inField = typing(ev.target);
		if (mod && !inField && ev.key.toLowerCase() === "z") {
			ev.preventDefault();
			travel(ed, ev.shiftKey ? 1 : -1);
			return;
		}
		if (mod && !inField && ev.key.toLowerCase() === "y") {
			ev.preventDefault();
			travel(ed, 1);
			return;
		}
		if (ed.selected == null) return;
		if (ev.key === "Escape") {
			ev.preventDefault();
			if (inField && ev.target instanceof HTMLElement) ev.target.blur();
			else select(ed, parentOf(ed.selected));
			return;
		}
		if (ev.altKey && (ev.key === "ArrowUp" || ev.key === "ArrowDown")) {
			ev.preventDefault();
			move(ed, ev.key === "ArrowUp" ? -1 : 1);
			return;
		}
		if (mod && ev.key.toLowerCase() === "d") {
			ev.preventDefault();
			duplicate(ed);
			return;
		}
		if (!inField && (ev.key === "Delete" || ev.key === "Backspace")) {
			ev.preventDefault();
			remove(ed);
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
		loadText(ed, t);
	});
	document.addEventListener("copy", (ev) => {
		if (typing(ev.target) || String(window.getSelection() ?? "")) return;
		ev.preventDefault();
		ev.clipboardData?.setData("text/plain", json(ed));
		toast(ed, "Copied the JSON.");
	});

	$("#ed-stage").addEventListener("scroll", () => place(ed));
	window.addEventListener("resize", () => place(ed));

	start(ed);
}

startEditor(createEditorState());
