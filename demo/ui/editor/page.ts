// The components editor (/editor, or `npm run demo -- --editor`): a message or a modal drawn on a canvas
// (canvas.tsx: the demo's HTML for each part, laid out on an SVG and dragged with
// dragology). Click a part to edit it in a popover beside it; drag parts to move them, and
// drag them in from the palette on the left. Parts make what holds them: a button beside a
// text makes a section, a button elsewhere a row, an image a gallery (model.ts).
// The JSON goes in and out by paste and copy (the buttons, or Ctrl+V / Ctrl+C anywhere),
// and by the URL's hash (the demo's "Open in editor"). The last document is kept in
// localStorage.
//
// The parts that don't depend on drawing are in page/: the state, the documents, the
// palette's templates, the popover's field schemas and reading their values.

import { $ } from "../dom.ts";
import { compactText } from "./compact.ts";
import { issues } from "./checks.ts";
import {
	allComponents,
	BOT_NAME,
	COMPONENT as C,
	FLAG,
	type Names,
	type ViewMessage,
} from "../../../sim/flow/view.ts";
import { mountCanvas, type CanvasState } from "./canvas.tsx";
import {
	allKeys,
	dropSpots,
	find,
	isModal,
	isV2,
	keyAt,
	pathOf as keyPath,
	remove as removePart,
	stripKeys,
	type Doc,
	type MessageDoc,
} from "./model.ts";
import { escapeHtml } from "../markdown.ts";
import { DESIGN_PREFIX } from "../../../src/bot/framework/design-code.ts";
import { designCode, readDesignCode, readEditorLink } from "../share.ts";
import { control } from "./controls.ts";
import {
	ancestors,
	arrayAt,
	isRecord,
	join,
	nodePath,
	parentOf,
	placeOf,
	put,
	recordAt,
	type Json,
} from "./paths.ts";
import {
	STORE,
	type EditorState,
	createEditorState,
	preview,
	pop,
} from "./page/state.ts";
import {
	sampleMessage,
	sampleModal,
	normalise,
	parse,
	get,
	asComponent,
	nameOfPart,
	freshId,
} from "./page/documents.ts";
import { type Item, made, palette, canvasPalette } from "./page/templates.ts";
import { rememberPictureLinks } from "./page/picture-links.ts";
import { fieldsFor } from "./page/fields.ts";
import {
	type Read,
	type FieldOf,
	listItemValue,
	fieldValue,
	showCustomColor,
	type FieldElement,
	fieldElement,
} from "./page/field-values.ts";

/** Records the document after a change (`key`: the field typed in, if any). */
function commit(ed: EditorState, key = ""): void {
	// parts from the popover's fields or JSON get keys
	ed.keys.assign(ed.doc);
	if (ed.history.record(JSON.stringify(ed.doc), { key, nowMs: Date.now() })) {
		localStorage.setItem(
			STORE,
			JSON.stringify({ doc: ed.doc, names: ed.names }),
		);
		rememberPictureLinks(ed.doc, localStorage);
	}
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

/**
 * A click on the canvas: selects the part; a string select's options, or an overflow menu's
 * items, show or hide. A click on an option, a menu's group or item keeps them showing.
 */
function clickPart(ed: EditorState, key: string): void {
	const part = key ? find(ed.doc, key)?.part : undefined;
	const inMenu =
		!!part &&
		((!("type" in part) && !("media" in part)) ||
			("type" in part && part.type === C.MENU_ACTION_ITEM));
	if (
		part &&
		"type" in part &&
		(part.type === C.STRING_SELECT || part.type === C.OVERFLOW_MENU)
	)
		ed.open = ed.open === key ? null : key;
	else if (!inMenu) ed.open = null;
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

export function select(ed: EditorState, path: string | null): void {
	ed.selected = path;
	draw(ed, { rebuild: true });
	if (path != null)
		pop.querySelector<HTMLElement>(
			".ep-fields textarea, .ep-fields input[type=text]",
		)?.focus({ preventScroll: true });
}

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
export function add(ed: EditorState, item: Item): void {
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

function drawIssues(ed: EditorState): void {
	const list = issues(ed.doc);
	const el = $("#ed-issues");
	el.className = list.length ? "bad" : "ok";
	el.textContent = list.length
		? `⚠ ${list.length === 1 ? list[0] : `${list.length} problems`}`
		: "✓ Discord would take it";
	el.title = list.join("\n");
}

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

export async function paste(ed: EditorState): Promise<void> {
	try {
		loadText(ed, await navigator.clipboard.readText());
	} catch {
		$("#ed-json").hidden = false;
		$<HTMLTextAreaElement>("#ed-json-text").select();
		toast(ed, "Paste the JSON here (Ctrl+V).");
	}
}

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
	// the pictures' signed links seen before, for the preview
	rememberPictureLinks(null, localStorage);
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
