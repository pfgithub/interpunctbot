// The string review page (demo/review.ts serves it and its API): every catalog entry on the
// left; the chosen one's code in an editor, and below it each recorded message, form or
// command list that shows it, which the server makes again with the code being written
// (/api/render) and the page draws with each entry marked (preview.ts).

import {
	BOT_NAME,
	type Names,
	type ViewMessage,
} from "../../../sim/flow/view.ts";
import { escapeHtml } from "../markdown.ts";
import { renderMessage, renderModal, type RenderContext } from "../render.ts";
import type {
	Context,
	PlacedTree,
	RenderRequest,
	RenderResponse,
	ReviewState,
	ReviewString,
	SaveResponse,
} from "../../review-api.ts";
import { liftMarks, mapShown, marksToHtml, withTrees } from "./preview.ts";

/** How many contexts a string shows before "Show all". */
const FIRST_CONTEXTS = 6;

const $ = <T extends HTMLElement>(id: string) =>
	document.getElementById(id) as T;
const list = $("list");
const progress = $("progress");
const search = $<HTMLInputElement>("search");
const editor = $("editor");
const empty = $("empty");
const meta = $("meta");
const textArea = $<HTMLTextAreaElement>("text");
const contextsEl = $("contexts");
const note = $("note");
const problemsEl = $("problems");

let state: ReviewState = { strings: [], contexts: [] };
/** the entries marked in the drawn contexts (their keys), by their place in the marks */
const places: string[] = [];
const placeOf = (key: string): number => {
	const at = places.indexOf(key);
	return at >= 0 ? at : places.push(key) - 1;
};
/** the last render asked for: a later answer replaces an earlier one */
let renders = 0;
/** the last check asked for */
let checks = 0;
let current: ReviewString | undefined;
let showAll = false;
/** the context the current string was reached from (by clicking it there): shown first */
let pinned: number | undefined;
let busy = false;

function filter(): string {
	return (
		document.querySelector<HTMLInputElement>('input[name="show"]:checked')
			?.value ?? "waiting"
	);
}

/** The strings the list shows, in its order. */
function shown(): ReviewString[] {
	const f = filter();
	const q = search.value.trim().toLowerCase();
	return state.strings
		.filter((s) =>
			f === "waiting"
				? s.status === "waiting"
				: f === "unseen"
					? s.contexts.length === 0
					: true,
		)
		.filter(
			(s) =>
				!q ||
				s.source.toLowerCase().includes(q) ||
				s.key.toLowerCase().includes(q),
		);
}

function drawProgress(): void {
	const total = state.strings.length;
	const approved = state.strings.filter(
		(s) => s.status === "approved",
	).length;
	const recorded = state.recordedAt
		? `Recorded ${new Date(state.recordedAt).toLocaleString()}; ${state.strings.filter((s) => s.contexts.length === 0).length} strings not in any recording.`
		: "No recording: run npm run strings:record to see the strings where they show.";
	progress.innerHTML =
		`${approved} of ${total} approved` +
		`<div class="bar"><span style="width:${total ? (100 * approved) / total : 0}%"></span></div>` +
		`<small>${escapeHtml(recorded)}</small>`;
}

function drawList(): void {
	const rows: string[] = [];
	let group = "";
	const items = shown();
	const counts = new Map<string, number>();
	for (const s of items) counts.set(s.group, (counts.get(s.group) ?? 0) + 1);
	for (const s of items) {
		if (s.group !== group) {
			group = s.group;
			rows.push(
				`<div class="s-group">${escapeHtml(group)}<small>${counts.get(group)}</small></div>`,
			);
		}
		const cls = [
			"s-row",
			s.status,
			s.contexts.length ? "" : "unseen",
			s.key === current?.key ? "current" : "",
		].join(" ");
		rows.push(
			`<button class="${cls}" data-key="${escapeHtml(s.key)}" title="${escapeHtml(s.source)}"><span class="dot"></span><span class="t">${escapeHtml(s.source.replace(/\s+/g, " "))}</span><span class="k">${escapeHtml(s.key.slice(s.group.length))}</span></button>`,
		);
	}
	list.innerHTML = rows.length
		? rows.join("")
		: '<div class="s-hint">Nothing here.</div>';
	list.querySelector(".s-row.current")?.scrollIntoView({ block: "nearest" });
}

/** A recorded message as the UI's renderer takes it. */
function viewOf(
	m: Extract<Context, { kind: "message" }>["message"],
): ViewMessage {
	return {
		id: "0",
		channelId: "0",
		author: { id: "bot", name: BOT_NAME, bot: true },
		content: m.content,
		embeds: m.embeds as ViewMessage["embeds"],
		components: m.components as ViewMessage["components"],
		attachments: m.attachments as ViewMessage["attachments"],
		...(m.poll ? { poll: m.poll as ViewMessage["poll"] } : {}),
		flags: m.flags,
		reactions: [],
		edited: false,
		...(m.flags & 64 ? { ephemeralFor: "me" } : {}),
		pings: { users: [], everyone: false },
		timestamp: "2026-01-01T12:00:00.000Z",
		type: 0,
	};
}

type CommandOption = {
	name: string;
	description?: string;
	options?: CommandOption[];
};

function commandLines(o: CommandOption, prefix: string, depth: number): string {
	const line = `<div class="command-line${depth ? " option" : ""}" style="padding-left:${depth * 24}px"><b>${escapeHtml(prefix + o.name)}</b><span>${escapeHtml(o.description ?? "")}</span></div>`;
	return (
		line +
		(o.options ?? [])
			.map((x) =>
				commandLines(
					x,
					depth === 0 ? prefix + o.name + " " : "",
					depth + 1,
				),
			)
			.join("")
	);
}

function drawContext(c: Context): string {
	const ctx: RenderContext = { names: c.names as Names, me: "me" };
	switch (c.kind) {
		case "message":
			return renderMessage(viewOf(c.message), ctx);
		case "modal":
			return renderModal(
				c.modal as Parameters<typeof renderModal>[0],
				{ users: [], roles: [], channels: [] },
				ctx,
			);
		case "choices":
			return `<div class="choice-list">${c.choices.map((x) => `<div class="choice-item">${escapeHtml(x.name)}</div>`).join("")}</div>`;
		case "command":
			return `<div class="commands">${commandLines(
				{
					...c.command,
					options: c.command.options as CommandOption[],
				},
				"/",
				0,
			)}</div>`;
	}
}

/** The contexts to show for `s`: different tests' first. */
/** The contexts to show for `s` (indexes): the pinned one, then different tests' first. */
function contextsFor(s: ReviewString): number[] {
	const seen = new Set<string>();
	const first: number[] = [];
	const rest: number[] = [];
	for (const i of s.contexts) {
		if (i === pinned) continue;
		const label = state.contexts[i]!.label;
		(seen.has(label) ? rest : first).push(i);
		seen.add(label);
	}
	return [
		...(pinned !== undefined && s.contexts.includes(pinned)
			? [pinned]
			: []),
		...first,
		...rest,
	];
}

/** A context drawn with its texts' trees `trees`, string `s`'s marked as current. */
function drawMarked(
	c: Context,
	trees: readonly PlacedTree[],
	s: ReviewString,
): string {
	const drawn = withTrees(c, placed(c, trees), placeOf);
	return marksToHtml(
		drawContext(mapShown(drawn, liftMarks) as Context),
		new Set(keysShown(s).map(placeOf)),
	);
}

/** The keys whose text is `s`'s: its own, or the entries that use it. */
function keysShown(s: ReviewString): string[] {
	return s.usedBy ?? [s.key];
}

/** A context's trees, at their paths in what drawContext draws. */
function placed(c: Context, trees: readonly PlacedTree[]): PlacedTree[] {
	// a command list draws the command (Context["command"]); the rest draw what they say
	const field = {
		message: "message",
		modal: "modal",
		choices: "choices",
		command: "command",
	}[c.kind];
	return trees.map((t) => ({ ...t, path: [field, ...t.path] }));
}

/** The strings drawn in the contexts, by how they stand: waiting or approved. */
function tagStrings(): void {
	const byKey = new Map(state.strings.map((s) => [s.key, s]));
	for (const el of contextsEl.querySelectorAll<HTMLElement>(".str")) {
		const key = places[Number(el.dataset.place)];
		const s = key ? byKey.get(key) : undefined;
		el.classList.add(s ? s.status : "gone");
		el.title = s
			? s.key === current?.key
				? "This string"
				: `${s.status === "approved" ? "Approved" : "Waiting"}: click to edit it`
			: "This string isn't in the code anymore";
	}
}

/** The current string's contexts, made again with the code in the editor. */
async function drawContexts(): Promise<void> {
	const s = current;
	if (!s) return;
	if (s.contexts.length === 0) {
		contextsEl.innerHTML =
			'<div class="s-hint">None of the tests made the bot send this string.</div>';
		return;
	}
	const all = contextsFor(s);
	const some = showAll ? all : all.slice(0, FIRST_CONTEXTS);
	const source = textArea.value;
	const request: RenderRequest = {
		contexts: some,
		...(source !== s.source ? { edit: { key: s.key, source } } : {}),
	};
	const n = ++renders;
	const res = (await (
		await fetch("/api/render", {
			method: "POST",
			body: JSON.stringify(request),
		})
	).json()) as RenderResponse;
	if (n !== renders || current !== s) return;
	const parts = some.map((i, at) => {
		const c = state.contexts[i]!;
		return `<div class="context" data-context="${i}"><div class="context-label">${escapeHtml(c.label || "when the bot starts (commands)")}</div><div class="context-body">${drawMarked(c, res.trees[at] ?? c.trees, s)}</div></div>`;
	});
	if (all.length > some.length)
		parts.push(
			`<button class="btn btn-plain" id="show-all">Show all ${all.length}</button>`,
		);
	contextsEl.innerHTML =
		(res.problems.length
			? `<div class="problems">${res.problems.map((p) => `<div>${escapeHtml(p)}</div>`).join("")}<small>These show as they were recorded.</small></div>`
			: "") + parts.join("");
	tagStrings();
}

/** Type errors in the code being written, after a pause in the typing. */
async function drawProblems(): Promise<void> {
	const s = current;
	if (!s) return;
	const n = ++checks;
	const source = textArea.value;
	if (source === s.source) {
		problemsEl.textContent = "";
		return;
	}
	const { problems } = (await (
		await fetch("/api/check", {
			method: "POST",
			body: JSON.stringify({ key: s.key, source }),
		})
	).json()) as { problems: string[] };
	if (n !== checks || current !== s) return;
	problemsEl.innerHTML = problems
		.map((p) => `<div>${escapeHtml(p)}</div>`)
		.join("");
}

function drawMeta(s: ReviewString): void {
	const lines = [
		`<span class="status ${s.status}">${s.status === "approved" ? "Approved" : "Waiting for review"}</span> <code class="key">${escapeHtml(s.key)}</code> <code>${escapeHtml(s.place.file)}:${s.place.line}</code>`,
	];
	if (s.note) lines.push(`<span class="s-note">${escapeHtml(s.note)}</span>`);
	if (s.key.includes("@"))
		lines.push(
			"Used by other strings of its file: below, the messages that show them.",
		);
	if (s.was !== undefined)
		lines.push(
			`Replaces the approved code:<pre class="was">${escapeHtml(s.was)}</pre>`,
		);
	meta.innerHTML = lines.map((l) => `<div>${l}</div>`).join("");
}

/** Lines of the editor: as many as its code has, a few more to write in. */
function fitEditor(): void {
	textArea.rows = Math.min(30, textArea.value.split("\n").length + 1);
}

function select(key: string | undefined, from?: number): void {
	current = state.strings.find((s) => s.key === key);
	showAll = false;
	pinned = from;
	note.textContent = "";
	note.className = "";
	problemsEl.textContent = "";
	empty.hidden = !!current;
	editor.hidden = !current;
	if (current) {
		drawMeta(current);
		textArea.value = current.source;
		fitEditor();
		void drawContexts();
		history.replaceState(null, "", `#${current.key}`);
	}
	drawList();
}

/** The string after the current one in the list. */
function nextId(): string | undefined {
	const items = shown();
	const i = items.findIndex((s) => s.key === current?.key);
	const next = items[i + 1] ?? items[0];
	return next?.key === current?.key ? undefined : next?.key;
}

async function load(): Promise<void> {
	state = (await (await fetch("/api/state")).json()) as ReviewState;
	drawProgress();
}

async function save(approve: boolean): Promise<void> {
	const s = current;
	if (!s || busy) return;
	const source = textArea.value;
	busy = true;
	const next = nextId();
	note.className = "";
	note.textContent = "Saving…";
	try {
		const res = (await (
			await fetch("/api/save", {
				method: "POST",
				body: JSON.stringify({ key: s.key, source, approve }),
			})
		).json()) as SaveResponse;
		if ("error" in res) {
			note.textContent = "Not saved: see the problems above.";
			note.className = "error";
			problemsEl.innerHTML = res.error
				.split("\n")
				.map((p) => `<div>${escapeHtml(p)}</div>`)
				.join("");
			return;
		}
		await load();
		select(approve ? next : s.key, approve ? undefined : pinned);
		if (!approve) note.textContent = "Saved.";
	} finally {
		busy = false;
	}
}

async function approveAsIs(): Promise<void> {
	const s = current;
	if (!s || busy) return;
	busy = true;
	try {
		const next = nextId();
		await fetch("/api/approve", {
			method: "POST",
			body: JSON.stringify({ keys: [s.key] }),
		});
		await load();
		select(next);
	} finally {
		busy = false;
	}
}

list.addEventListener("click", (e) => {
	const row = (e.target as HTMLElement).closest<HTMLElement>(".s-row");
	if (row) select(row.dataset.key);
});
contextsEl.addEventListener("click", (e) => {
	const target = e.target as HTMLElement;
	if (target.id === "show-all") {
		showAll = true;
		void drawContexts();
		return;
	}
	// the drawn messages' buttons and links do nothing here
	if (target.closest("a, button, form")) e.preventDefault();
	// another string in the message: edit it, with this message first
	const str = target.closest<HTMLElement>(".str");
	const key = str ? places[Number(str.dataset.place)] : undefined;
	if (!key || key === current?.key) return;
	const from = Number(
		target.closest<HTMLElement>(".context")?.dataset.context,
	);
	select(key, Number.isNaN(from) ? undefined : from);
	document.getElementById("main")!.scrollTop = 0;
});
contextsEl.addEventListener("submit", (e) => e.preventDefault());
/** `fn` once nothing has called this for `ms`. */
function debounced(fn: () => void, ms: number): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	return () => {
		clearTimeout(timer);
		timer = setTimeout(fn, ms);
	};
}
const redraw = debounced(() => void drawContexts(), 150);
const recheck = debounced(() => void drawProblems(), 700);
textArea.addEventListener("input", () => {
	fitEditor();
	redraw();
	recheck();
});
// the code is indented with tabs: Tab writes one
textArea.addEventListener("keydown", (e) => {
	if (e.key !== "Tab" || e.ctrlKey || e.altKey || e.metaKey) return;
	e.preventDefault();
	textArea.setRangeText(
		"\t",
		textArea.selectionStart,
		textArea.selectionEnd,
		"end",
	);
	textArea.dispatchEvent(new Event("input"));
});
search.addEventListener("input", drawList);
document.getElementById("filters")!.addEventListener("change", drawList);
$("save-approve").addEventListener("click", () => void save(true));
$("save").addEventListener("click", () => void save(false));
$("approve").addEventListener("click", () => void approveAsIs());
$("next").addEventListener("click", () => select(nextId()));
document.addEventListener("keydown", (e) => {
	if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
		e.preventDefault();
		void save(true);
	} else if (e.key === "ArrowDown" && e.altKey) {
		e.preventDefault();
		select(nextId());
	}
});

await load();
select(decodeURIComponent(location.hash.slice(1)) || shown()[0]?.key);
