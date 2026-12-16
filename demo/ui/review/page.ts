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
import { markHtml, replaceString } from "./preview.ts";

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
let current: ReviewString | undefined;
let showAll = false;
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
				s.places.some((p) => p.file.toLowerCase().includes(q)),
		)
		.sort(
			(a, b) =>
				a.group.localeCompare(b.group) ||
				(a.places[0]?.file ?? "").localeCompare(
					b.places[0]?.file ?? "",
				) ||
				(a.places[0]?.line ?? 0) - (b.places[0]?.line ?? 0),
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
			`<button class="${cls}" data-id="${s.id}" title="${escapeHtml(s.text)}"><span class="dot"></span><span class="t">${escapeHtml(s.text.replace(/\n/g, " ⏎ "))}</span></button>`,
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
function contextsFor(s: ReviewString): Context[] {
	const all = s.contexts.map((i) => state.contexts[i]!);
	const seen = new Set<string>();
	const first: Context[] = [];
	const rest: Context[] = [];
	for (const c of all) {
		(seen.has(c.label) ? rest : first).push(c);
		seen.add(c.label);
	}
	return [...first, ...rest];
}

function drawContexts(): void {
	const s = current;
	if (!s) return;
	if (s.contexts.length === 0) {
		void drawSource(s);
		return;
	}
	const recorded = s.recordedAs ?? s.text;
	const text = textArea.value;
	const all = contextsFor(s);
	const some = showAll ? all : all.slice(0, FIRST_CONTEXTS);
	const parts = some.map((c) => {
		const { payload } = replaceString(c, recorded, text);
		return `<div class="context"><div class="context-label">${escapeHtml(c.label || "when the bot starts (commands)")}</div><div class="context-body">${markHtml(drawContext(payload))}</div></div>`;
	});
	if (all.length > some.length)
		parts.push(
			`<button class="btn btn-plain" id="show-all">Show all ${all.length}</button>`,
		);
	contextsEl.innerHTML = parts.join("");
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
		`<span class="status ${s.status}">${s.status === "approved" ? "Approved" : "Waiting for review"}</span>`,
		s.places
			.map(
				(p) =>
					`<code>${escapeHtml(p.file)}:${p.line}</code> ${escapeHtml(p.where)}`,
			)
			.join("<br>"),
	];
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

function select(id: string | undefined): void {
	current = state.strings.find((s) => s.id === id);
	showAll = false;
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

function slots(t: string): number {
	return t.split("{}").length - 1;
}

async function save(approve: boolean): Promise<void> {
	const s = current;
	if (!s || busy) return;
	const text = textArea.value;
	if (slots(text) !== slots(s.text)) {
		note.textContent = `The text needs ${slots(s.text)} {} (one for each value); it has ${slots(text)}.`;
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
		select(approve ? next : res.id);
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
	if ((e.target as HTMLElement).id === "show-all") {
		showAll = true;
		drawContexts();
	}
	// the drawn messages' buttons and links do nothing here
	if ((e.target as HTMLElement).closest("a, button, form"))
		e.preventDefault();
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
select(location.hash.slice(1) || shown()[0]?.id);
