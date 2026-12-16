// The string review page (demo/review.ts serves it and its API): every string on the left;
// the chosen one in an editor, and below it each recorded message, form or command list
// that shows it, redrawn with the text being written in it (preview.ts).

import {
	BOT_NAME,
	type Names,
	type ViewMessage,
} from "../../../sim/flow/view.ts";
import { escapeHtml } from "../markdown.ts";
import { renderMessage, renderModal, type RenderContext } from "../render.ts";
import type {
	Context,
	ReviewState,
	ReviewString,
	SaveResponse,
	SourceSnippet,
} from "../../review-api.ts";
import {
	editOptions,
	liftMarks,
	mapShown,
	marksToHtml,
	withTrees,
	slotsOf,
	splitSlots,
} from "./preview.ts";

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

let state: ReviewState = { strings: [], contexts: [] };
/** the strings marked in the drawn contexts (their ids), by their place in the marks */
const places: string[] = [];
const placeOf = (id: string): number => {
	const at = places.indexOf(id);
	return at >= 0 ? at : places.push(id) - 1;
};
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
				s.text.toLowerCase().includes(q) ||
				s.id.toLowerCase().includes(q),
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
			s.id === current?.id ? "current" : "",
		].join(" ");
		rows.push(
			`<button class="${cls}" data-id="${s.id}" title="${escapeHtml(s.text)}"><span class="dot"></span><span class="t">${escapeHtml(s.text.replace(/\n/g, " ⏎ "))}</span><span class="k">${escapeHtml(s.id.slice(s.group.length + 1))}</span></button>`,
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

/** A recorded context drawn with string `s` written as `text`, its strings as elements. */
function drawMarked(c: Context, s: ReviewString, text: string): string {
	const o = editOptions({ id: s.id, recorded: s.recordedAs ?? s.text, text });
	const drawn = withTrees(c, treesOf(c), o, placeOf);
	return marksToHtml(
		drawContext(mapShown(drawn, liftMarks) as Context),
		new Set([placeOf(s.id)]),
	);
}

/** A context's trees, at their paths in what drawContext draws. */
function treesOf(c: Context): Context["trees"] {
	// a command list draws the command (Context["command"]); the rest draw what they say
	const field = {
		message: "message",
		modal: "modal",
		choices: "choices",
		command: "command",
	}[c.kind];
	return c.trees.map((t) => ({ ...t, path: [field, ...t.path] }));
}

/** The strings drawn in the contexts, by how they stand: waiting or approved. */
function tagStrings(): void {
	const byId = new Map(state.strings.map((s) => [s.id, s]));
	for (const el of contextsEl.querySelectorAll<HTMLElement>(".str")) {
		const id = places[Number(el.dataset.place)];
		const s = id ? byId.get(id) : undefined;
		el.classList.add(s ? s.status : "gone");
		el.title = s
			? s.id === current?.id
				? "This string"
				: `${s.status === "approved" ? "Approved" : "Waiting"}: click to edit it`
			: "This string isn't in the code anymore";
	}
}

function drawContexts(): void {
	const s = current;
	if (!s) return;
	if (s.contexts.length === 0) {
		void drawSource(s);
		return;
	}
	const text = textArea.value;
	const all = contextsFor(s);
	const some = showAll ? all : all.slice(0, FIRST_CONTEXTS);
	const parts = some.map((i) => {
		const c = state.contexts[i]!;
		return `<div class="context" data-context="${i}"><div class="context-label">${escapeHtml(c.label || "when the bot starts (commands)")}</div><div class="context-body">${drawMarked(c, s, text)}</div></div>`;
	});
	if (all.length > some.length)
		parts.push(
			`<button class="btn btn-plain" id="show-all">Show all ${all.length}</button>`,
		);
	contextsEl.innerHTML = parts.join("");
	tagStrings();
}

async function drawSource(s: ReviewString): Promise<void> {
	const snippets = (await (
		await fetch(`/api/source?id=${s.id}`)
	).json()) as SourceSnippet[];
	if (current?.id !== s.id) return;
	contextsEl.innerHTML =
		'<div class="s-hint">None of the tests made the bot send this string: here it is in the code.</div>' +
		snippets
			.map(
				(sn) =>
					`<div class="context-label">${escapeHtml(sn.file)}:${sn.line}</div><div class="snippet">${sn.lines
						.map(
							(l, i) =>
								`<div${sn.from + i === sn.line ? ' class="here"' : ""}><span class="n">${sn.from + i}</span>${escapeHtml(l)}</div>`,
						)
						.join("")}</div>`,
			)
			.join("");
}

function drawMeta(s: ReviewString): void {
	const lines = [
		`<span class="status ${s.status}">${s.status === "approved" ? "Approved" : "Waiting for review"}</span> <code class="key">${escapeHtml(s.id)}</code> ` +
			s.places
				.map((p) => `<code>${escapeHtml(p.file)}:${p.line}</code>`)
				.join(" "),
	];
	if (s.note) lines.push(`<span class="s-note">${escapeHtml(s.note)}</span>`);
	const values = slotsOf(s.text);
	if (values.length)
		lines.push(
			`Values: ${values.map((v) => `<code>\${${escapeHtml(v)}}</code>`).join(" ")} (keep each; their order can change)`,
		);
	if (s.was !== undefined)
		lines.push(
			`Replaces the approved <code>${escapeHtml(JSON.stringify(s.was))}</code>`,
		);
	if (s.recordedAs !== undefined)
		lines.push(
			`Recorded as <code>${escapeHtml(JSON.stringify(s.recordedAs))}</code> (below, with the text above in its place)`,
		);
	meta.innerHTML = lines.map((l) => `<div>${l}</div>`).join("");
}

function select(id: string | undefined, from?: number): void {
	current = state.strings.find((s) => s.id === id);
	showAll = false;
	pinned = from;
	note.textContent = "";
	note.className = "";
	empty.hidden = !!current;
	editor.hidden = !current;
	if (current) {
		drawMeta(current);
		textArea.value = current.text;
		drawContexts();
		history.replaceState(null, "", `#${current.id}`);
	}
	drawList();
}

/** The string after the current one in the list. */
function nextId(): string | undefined {
	const items = shown();
	const i = items.findIndex((s) => s.id === current?.id);
	const next = items[i + 1] ?? items[0];
	return next?.id === current?.id ? undefined : next?.id;
}

async function load(): Promise<void> {
	state = (await (await fetch("/api/state")).json()) as ReviewState;
	drawProgress();
}

async function save(approve: boolean): Promise<void> {
	const s = current;
	if (!s || busy) return;
	const text = textArea.value;
	try {
		splitSlots(text, slotsOf(s.text));
	} catch (e) {
		note.textContent = `Not saved: ${e instanceof Error ? e.message : String(e)}.`;
		note.className = "error";
		return;
	}
	busy = true;
	const next = nextId();
	note.className = "";
	note.textContent = "Saving…";
	try {
		const res = (await (
			await fetch("/api/save", {
				method: "POST",
				body: JSON.stringify({ id: s.id, text, approve }),
			})
		).json()) as SaveResponse;
		if ("error" in res) {
			note.textContent = res.error;
			note.className = "error";
			return;
		}
		await load();
		select(approve ? next : s.id, approve ? undefined : pinned);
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
			body: JSON.stringify({ ids: [s.id] }),
		});
		await load();
		select(next);
	} finally {
		busy = false;
	}
}

list.addEventListener("click", (e) => {
	const row = (e.target as HTMLElement).closest<HTMLElement>(".s-row");
	if (row) select(row.dataset.id);
});
contextsEl.addEventListener("click", (e) => {
	const target = e.target as HTMLElement;
	if (target.id === "show-all") {
		showAll = true;
		drawContexts();
		return;
	}
	// the drawn messages' buttons and links do nothing here
	if (target.closest("a, button, form")) e.preventDefault();
	// another string in the message: edit it, with this message first
	const str = target.closest<HTMLElement>(".str");
	const id = str ? places[Number(str.dataset.place)] : undefined;
	if (!id || id === current?.id) return;
	const from = Number(
		target.closest<HTMLElement>(".context")?.dataset.context,
	);
	select(id, Number.isNaN(from) ? undefined : from);
	document.getElementById("main")!.scrollTop = 0;
});
contextsEl.addEventListener("submit", (e) => e.preventDefault());
textArea.addEventListener("input", drawContexts);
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
select(decodeURIComponent(location.hash.slice(1)) || shown()[0]?.id);
