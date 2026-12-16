// The string review on the page (`npm run strings:review`): the bot's user-facing strings
// marked where they show (messages, buttons, selects, forms, the slash command list), a
// panel listing them, and an editor that saves a string's new text into the code and
// approves it. The server rebuilds the bot and plays the flow again after an edit.
//
// A string is found on the page by its text: its pieces between values (`{}`), with the
// markdown taken out, matched in the text the page shows. The longest piece wins where two
// overlap.

import { $ } from "../dom.ts";
import { escapeHtml } from "../markdown.ts";
import type { StringsState, StringView } from "../../socket-messages.ts";
import type { PageState } from "./page-state.ts";
import { send } from "./server.ts";
import { findPieces, GAP, type Index, stringIndex } from "../strings-match.ts";

/** Where strings are looked for on the page. */
const ROOTS =
	"#panes .msg, [id^=pane-modal-], #suggestions, #slash-form, #popover";
/** Elements inside a line of text: the rest start a block of their own. */
const INLINE = new Set([
	"A",
	"B",
	"CODE",
	"DEL",
	"EM",
	"I",
	"IMG",
	"INS",
	"MARK",
	"S",
	"SMALL",
	"SPAN",
	"STRONG",
	"SUB",
	"SUP",
	"U",
]);
/** What a label can have around its text: spaces and emoji ("📮 Post the button"). */
const EDGE = /[\s\uE000\p{Extended_Pictographic}\uFE0F\u200D]*/u;
/** What the page draws itself, not the bot: never marked. */
const PAGE_OWN =
	"script, style, textarea, .msg-head, .thinking, .ephemeral-note, .edited, .reactions, .modal-tools, .modal-close, .modal-foot, .chevron, .option-name, .str-skip";

/** Take the marks out of `root`, back to its own text. */
function unmark(root: Element): void {
	for (const m of root.querySelectorAll("mark.str"))
		m.replaceWith(...m.childNodes);
	for (const el of root.querySelectorAll(".str-attr")) {
		el.classList.remove("str-attr", "waiting", "approved", "edited");
		delete (el as HTMLElement).dataset.strIds;
	}
	root.normalize();
}

function statusClass(ids: string[], idx: Index): string {
	const views = ids
		.map((id) => idx.byId.get(id))
		.filter((s) => s !== undefined);
	if (views.some((s) => s.shownAs !== undefined)) return "edited";
	return views.some((s) => s.status === "waiting") ? "waiting" : "approved";
}

/** Mark the strings in `root`; returns the ids it found. */
function mark(root: Element, idx: Index): string[] {
	const found = new Set<string>();
	// the text nodes, where each starts in the root's text, and each element's trimmed text
	const nodes: { node: Text; start: number }[] = [];
	const blocks = new Set<string>();
	let text = "";
	const walk = (el: Element): void => {
		const from = text.length;
		for (const child of el.childNodes) {
			if (child instanceof Text) {
				nodes.push({ node: child, start: text.length });
				text += child.data;
			} else if (child instanceof Element && !child.matches(PAGE_OWN)) {
				// a block's text doesn't run into the next one's ("Staff" + "Pinged when…")
				const block = !INLINE.has(child.tagName);
				if (block) text += GAP;
				walk(child);
				if (block) text += GAP;
			}
		}
		const own = text.slice(from);
		for (const edge of [/[\s\uE000]*/u, EDGE]) {
			const lead = edge.exec(own)![0].length;
			const rest = own.slice(lead);
			const trail = edge.exec([...rest].reverse().join(""))![0].length;
			if (rest.length > trail)
				blocks.add(`${from + lead}:${from + own.length - trail}`);
		}
	};
	walk(root);
	const edges = new Set(nodes.map((n) => n.start));
	for (const n of nodes) edges.add(n.start + n.node.data.length);
	const places = findPieces(text, idx, blocks, edges);
	for (const p of places) for (const id of p.ids) found.add(id);
	// wrap each place's part of each text node, from the end so offsets hold
	for (let i = nodes.length - 1; i >= 0; i--) {
		const { node, start } = nodes[i]!;
		const end = start + node.data.length;
		const inNode = places.filter((p) => p.start < end && p.end > start);
		for (const p of inNode.reverse()) {
			const from = Math.max(p.start, start) - start;
			const to = Math.min(p.end, end) - start;
			const range = document.createRange();
			range.setStart(node, from);
			range.setEnd(node, to);
			const m = document.createElement("mark");
			m.className = `str ${statusClass(p.ids, idx)}`;
			m.dataset.strIds = p.ids.join(" ");
			range.surroundContents(m);
		}
	}
	// a form field's placeholder is the string's whole text
	for (const el of root.querySelectorAll<HTMLInputElement>(
		"input[placeholder], textarea[placeholder]",
	)) {
		const ph = el.placeholder.trim();
		const hit = idx.pieces.find(([p]) => p === ph);
		if (!hit) continue;
		el.classList.add("str-attr", statusClass(hit[1], idx));
		el.dataset.strIds = hit[1].join(" ");
		for (const id of hit[1]) found.add(id);
	}
	return [...found];
}

let scheduled = false;
let generation = 0;

/** Mark the strings on the page again soon (after what is drawing now). */
function markSoon(ui: PageState): void {
	if (!ui.strings || scheduled) return;
	scheduled = true;
	requestAnimationFrame(() => {
		scheduled = false;
		markPage(ui);
	});
}

function markPage(ui: PageState): void {
	if (!ui.strings) return;
	const idx = stringIndex(ui.strings);
	const onScreen = new Set<string>();
	for (const root of document.querySelectorAll<HTMLElement>(ROOTS)) {
		// unchanged since it was marked: the same text, strings and marks (its contents
		// drawn again with the same text have lost their marks)
		const marked = root.querySelectorAll<HTMLElement>("[data-str-ids]");
		const sig = `${generation}:${marked.length}:${root.textContent}`;
		if (root.dataset.strSig === sig) {
			for (const m of marked)
				for (const id of m.dataset.strIds!.split(" ")) onScreen.add(id);
			continue;
		}
		unmark(root);
		for (const id of mark(root, idx)) onScreen.add(id);
		const now = root.querySelectorAll("[data-str-ids]").length;
		root.dataset.strSig = `${generation}:${now}:${root.textContent}`;
	}
	const before = [...ui.stringsOnScreen].sort().join();
	ui.stringsOnScreen = onScreen;
	if ([...onScreen].sort().join() !== before) renderStringsPanel(ui);
}

/** New strings from the server: the panel, the marks and an open editor follow. */
export function stringsArrived(ui: PageState, st: StringsState): void {
	ui.strings = st;
	generation++;
	$("#strings-box").hidden = false;
	document.body.classList.add("reviewing");
	document.body.classList.toggle("str-click", ui.stringsClick);
	renderStringsPanel(ui);
	// an edited string has a new id: the editor follows it
	const open = ui.stringEditor;
	if (open && !st.strings.some((s) => s.id === open.id)) {
		const now = st.strings.find((s) => s.text === open.saved);
		if (now) openEditor(ui, now.id);
		else closeEditor(ui);
	} else if (open) drawEditor(ui);
	markSoon(ui);
}

function placesText(s: StringView): string {
	return s.places.map((p) => `${p.file}:${p.line}`).join(", ");
}

function listed(ui: PageState): StringView[] {
	const st = ui.strings!;
	const q = ui.stringsQuery.trim().toLowerCase();
	return st.strings.filter((s) => {
		if (ui.stringsFilter === "screen" && !ui.stringsOnScreen.has(s.id))
			return false;
		if (ui.stringsFilter === "waiting" && s.status !== "waiting")
			return false;
		return (
			!q ||
			s.text.toLowerCase().includes(q) ||
			s.places.some((p) => p.file.includes(q))
		);
	});
}

const LIST_MAX = 300;

function renderStringsPanel(ui: PageState): void {
	const st = ui.strings;
	if (!st) return;
	const total = st.strings.length;
	const build =
		st.build === "building"
			? '<span class="str-build">rebuilding the bot and playing the flow again…</span>'
			: st.edited > 0
				? `<span class="str-build">${st.edited} edited: rebuilding soon</span>`
				: "";
	const tab = (f: PageState["stringsFilter"], label: string) =>
		`<button class="str-tab${ui.stringsFilter === f ? " active" : ""}" data-act="strings-filter" data-filter="${f}">${label}</button>`;
	const head =
		`<div class="str-counts"><b>${st.waiting}</b> of ${total} waiting for review ${build}</div>` +
		(st.error
			? `<div class="str-error">${escapeHtml(st.error)}</div>`
			: "") +
		`<div class="str-tabs">${tab("screen", `On screen (${ui.stringsOnScreen.size})`)}${tab("waiting", "Waiting")}${tab("all", "All")}</div>` +
		`<label class="str-click"><input type="checkbox" id="strings-click"${ui.stringsClick ? " checked" : ""}> Click a marked text to edit it <span class="hint">(E)</span></label>`;
	if ($("#strings-head").dataset.html !== head) {
		$("#strings-head").innerHTML = head;
		$("#strings-head").dataset.html = head;
	}
	const items = listed(ui);
	const html =
		items
			.slice(0, LIST_MAX)
			.map(
				(s) =>
					`<button class="str-item ${s.shownAs !== undefined ? "edited" : s.status}${ui.stringEditor?.id === s.id ? " active" : ""}" data-act="strings-open" data-id="${s.id}" title="${escapeHtml(placesText(s))}">` +
					`<span class="str-text">${escapeHtml(s.text)}</span>` +
					`<span class="str-where">${escapeHtml(s.places[0]!.file.replace(/^src\/bot\//, ""))}:${s.places[0]!.line}${s.places.length > 1 ? ` +${s.places.length - 1}` : ""}</span></button>`,
			)
			.join("") +
		(items.length > LIST_MAX
			? `<div class="hint">${items.length - LIST_MAX} more: search to narrow it down</div>`
			: items.length === 0
				? `<div class="hint">${ui.stringsFilter === "screen" ? "No strings on screen: play the flow or use the bot." : "None."}</div>`
				: "");
	const list = $("#strings-list");
	if (list.dataset.html !== html) {
		list.innerHTML = html;
		list.dataset.html = html;
	}
}

/** A word diff of `a` → `b`, as HTML: removed words struck through, added ones marked. */
function diffHtml(a: string, b: string): string {
	const wa = a.split(/(\s+)/);
	const wb = b.split(/(\s+)/);
	// longest common subsequence over words (texts are short)
	const n = wa.length;
	const m = wb.length;
	const lcs: number[][] = Array.from({ length: n + 1 }, () =>
		new Array<number>(m + 1).fill(0),
	);
	for (let i = n - 1; i >= 0; i--)
		for (let j = m - 1; j >= 0; j--)
			lcs[i]![j] =
				wa[i] === wb[j]
					? lcs[i + 1]![j + 1]! + 1
					: Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
	let out = "";
	let i = 0;
	let j = 0;
	while (i < n || j < m) {
		if (i < n && j < m && wa[i] === wb[j]) {
			out += escapeHtml(wa[i]!);
			i++;
			j++;
		} else if (j < m && (i === n || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) {
			out += `<ins>${escapeHtml(wb[j]!)}</ins>`;
			j++;
		} else {
			out += `<del>${escapeHtml(wa[i]!)}</del>`;
			i++;
		}
	}
	return out;
}

function openEditor(ui: PageState, id: string, anchor?: HTMLElement): void {
	const s = ui.strings?.strings.find((x) => x.id === id);
	if (!s) return;
	const prev = ui.stringEditor;
	const r = anchor?.getBoundingClientRect();
	ui.stringEditor = {
		id,
		saved: s.text,
		...(prev?.choices ? { choices: prev.choices } : {}),
		...(r
			? { at: { x: r.left, y: r.bottom } }
			: prev?.at
				? { at: prev.at }
				: {}),
	};
	drawEditor(ui, true);
	renderStringsPanel(ui);
}

/** From a marked text with several strings: which one to edit. */
function chooseString(ui: PageState, ids: string[], anchor: HTMLElement): void {
	if (ids.length === 1) {
		ui.stringEditor = undefined;
		openEditor(ui, ids[0]!, anchor);
		return;
	}
	ui.stringEditor = undefined;
	openEditor(ui, ids[0]!, anchor);
	ui.stringEditor!.choices = ids;
	drawEditor(ui);
}

function closeEditor(ui: PageState): void {
	ui.stringEditor = undefined;
	const box = $("#string-editor");
	box.hidden = true;
	box.innerHTML = "";
	renderStringsPanel(ui);
}

function drawEditor(ui: PageState, fresh = false): void {
	const open = ui.stringEditor;
	const s = open && ui.strings?.strings.find((x) => x.id === open.id);
	const box = $("#string-editor");
	if (!open || !s) {
		box.hidden = true;
		return;
	}
	const textarea = box.querySelector<HTMLTextAreaElement>("textarea");
	// keep what is being typed when the strings update under it
	const typing = !fresh && textarea ? textarea.value : s.text;
	const choices = (open.choices ?? [])
		.map((id) => ui.strings!.strings.find((x) => x.id === id))
		.filter((x) => x !== undefined);
	const values = s.text.split("{}").length - 1;
	box.innerHTML =
		`<div class="str-ed-head"><b>${s.shownAs !== undefined ? "Edited: rebuilding" : s.status === "waiting" ? "Waiting for review" : "Approved"}</b>` +
		`<button class="str-ed-close" data-act="strings-close" title="Close (Esc)">✕</button></div>` +
		(choices.length > 1
			? `<div class="str-choices">This text is in ${choices.length} strings: ${choices
					.map(
						(c) =>
							`<button class="str-choice${c.id === s.id ? " active" : ""}" data-act="strings-open" data-id="${c.id}">${escapeHtml(c.text.slice(0, 40))}${c.text.length > 40 ? "…" : ""}</button>`,
					)
					.join("")}</div>`
			: "") +
		`<div class="str-places">${s.places
			.map(
				(p) =>
					`<div><code>${escapeHtml(p.file)}:${p.line}</code>${p.where ? ` <span class="hint">${escapeHtml(p.where)}</span>` : ""}</div>`,
			)
			.join("")}</div>` +
		(s.was !== undefined
			? `<div class="str-was"><div class="hint">Changed from the approved text:</div><div class="str-diff">${diffHtml(s.was, s.text)}</div></div>`
			: "") +
		`<textarea id="string-text" rows="${Math.min(12, Math.max(3, Math.ceil(s.text.length / 50) + s.text.split("\n").length))}" spellcheck="true"></textarea>` +
		`<div class="hint">${values ? `Keep the ${values} {}: each is a value the code puts in (a name, a number, a mention). ` : ""}Markdown as Discord shows it. Ctrl+Enter saves and approves.</div>` +
		`<div class="str-ed-buttons">` +
		`<button class="btn-primary" data-act="strings-save" data-approve="1">Save and approve</button>` +
		`<button data-act="strings-save" title="Write it in the code, still waiting for review">Save without approving</button>` +
		(s.status === "waiting"
			? `<button data-act="strings-approve" title="Approve the text as it is">Approve as is</button>`
			: "") +
		`</div>`;
	const ta = box.querySelector<HTMLTextAreaElement>("textarea")!;
	ta.value = typing;
	box.hidden = false;
	const at = open.at;
	if (at) {
		const w = box.offsetWidth;
		const h = box.offsetHeight;
		box.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - w - 8))}px`;
		box.style.top = `${Math.max(8, Math.min(at.y + 6, window.innerHeight - h - 8))}px`;
		box.style.right = "";
	} else {
		box.style.left = "";
		box.style.right = "330px";
		box.style.top = "60px";
	}
	if (fresh) {
		ta.focus();
		ta.setSelectionRange(ta.value.length, ta.value.length);
	}
}

function save(ui: PageState, andApprove: boolean): void {
	const open = ui.stringEditor;
	const s = open && ui.strings?.strings.find((x) => x.id === open.id);
	if (!open || !s) return;
	const text = $<HTMLTextAreaElement>("#string-text").value;
	if (text === s.text) {
		if (andApprove && s.status === "waiting")
			send({ type: "strings-approve", ids: [s.id] });
		return;
	}
	open.saved = text;
	send({ type: "strings-save", id: s.id, text, approve: andApprove });
}

/** The page's handlers for the string review (clicks by data-act, keys, the marks). */
export const STRING_CLICKS: Record<
	string,
	(ui: PageState, el: HTMLElement) => void
> = {
	"strings-filter": (ui, el) => {
		ui.stringsFilter = el.dataset.filter as PageState["stringsFilter"];
		renderStringsPanel(ui);
	},
	"strings-open": (ui, el) => openEditor(ui, el.dataset.id!),
	"strings-close": (ui) => closeEditor(ui),
	"strings-save": (ui, el) => save(ui, el.dataset.approve === "1"),
	"strings-approve": (ui) => {
		const id = ui.stringEditor?.id;
		if (id) send({ type: "strings-approve", ids: [id] });
	},
};

/** Wire the review's own events: marks open the editor (before the page's own clicks). */
export function startStrings(ui: PageState): void {
	const hit = (ev: Event) =>
		ui.strings && ui.stringsClick
			? (ev.target as HTMLElement).closest<HTMLElement>(
					"mark.str, .str-attr",
				)
			: null;
	// a marked text in a button or a select opens the editor, not the button
	for (const type of ["pointerdown", "mousedown", "focusin"])
		document.addEventListener(
			type,
			(ev) => {
				if (hit(ev)) {
					// before the page's own handlers (registered after these), which would
					// press the button or take over from the flow
					ev.stopImmediatePropagation();
					if (type !== "focusin") ev.preventDefault();
				}
			},
			true,
		);
	document.addEventListener(
		"click",
		(ev) => {
			const m = hit(ev);
			if (!m) return;
			ev.preventDefault();
			ev.stopImmediatePropagation();
			chooseString(ui, m.dataset.strIds!.split(" "), m);
		},
		true,
	);
	document.addEventListener("input", (ev) => {
		const t = ev.target as HTMLInputElement;
		if (t.id === "strings-search") {
			ui.stringsQuery = t.value;
			renderStringsPanel(ui);
		}
	});
	document.addEventListener("change", (ev) => {
		const t = ev.target as HTMLInputElement;
		if (t.id === "strings-click") {
			ui.stringsClick = t.checked;
			document.body.classList.toggle("str-click", ui.stringsClick);
		}
	});
	document.addEventListener("keydown", (ev) => {
		if (!ui.strings) return;
		const t = ev.target as HTMLElement;
		if (
			t.id === "string-text" &&
			ev.key === "Enter" &&
			(ev.ctrlKey || ev.metaKey)
		) {
			ev.preventDefault();
			save(ui, true);
			return;
		}
		if (ev.key === "Escape" && ui.stringEditor) {
			closeEditor(ui);
			return;
		}
		const typing = t.closest("input, textarea, select, [contenteditable]");
		if (
			!typing &&
			(ev.key === "e" || ev.key === "E") &&
			!ev.ctrlKey &&
			!ev.metaKey &&
			!ev.altKey
		) {
			ui.stringsClick = !ui.stringsClick;
			document.body.classList.toggle("str-click", ui.stringsClick);
			renderStringsPanel(ui);
		}
	});
	// whatever the page draws (messages, a select's options, a form) gets its marks
	new MutationObserver(() => markSoon(ui)).observe(document.body, {
		childList: true,
		subtree: true,
		characterData: true,
	});
}
