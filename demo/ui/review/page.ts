// The string review page (demo/review.ts serves it and its API): every catalog entry on the
// left; the chosen one's code in an editor, and below it each recorded message, form or
// command list that shows it, which the server makes again with the code being written
// (/api/render) and the page draws with each entry marked (preview.ts).

import {
	BOT_NAME,
	type Names,
	type ViewMessage,
} from "../../../sim/flow/view.ts";
import { escapeHtml, inline } from "../markdown.ts";
import {
	avatarColor,
	renderMessage,
	renderModal,
	type RenderContext,
} from "../render.ts";
import type {
	Context,
	ExampleAt,
	ExampleFlag,
	FlagRequest,
	PlacedTree,
	RenderRequest,
	RenderResponse,
	ReviewState,
	ReviewString,
	SaveResponse,
} from "../../review-api.ts";
import { liftMarks, mapShown, marksToHtml, withTrees } from "./preview.ts";
import { sidebarHtml, sitePageHtml } from "./site-page.ts";
import { START } from "./marks.ts";
import { type Area, layout, nextKey } from "./order.ts";
import { exampleAt } from "./examples.ts";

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
const flagEl = $("flag");

let state: ReviewState = { strings: [], contexts: [] };
/**
 * The string an entry's key in a tree is: the key itself, or for a text in a list of objects
 * (`….samples.what`) the list's (`….samples`), the string it is part of.
 */
function stringKeyOf(key: string): string {
	const known = (k: string) => state.strings.some((s) => s.key === k);
	for (let k = key; ; k = k.slice(0, k.lastIndexOf("."))) {
		if (known(k)) return k;
		if (!k.includes(".")) return key;
	}
}
/** the entries marked in the drawn contexts (their keys), by their place in the marks */
const places: string[] = [];
const placeOf = (tree: string): number => {
	const key = stringKeyOf(tree);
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
/** the areas whose strings the list hides (their heading pressed), kept between visits */
const folded = new Set<string>(
	JSON.parse(localStorage.getItem("review-folded") ?? "[]") as string[],
);

/** Whether a test made the bot send `s`. */
const recordedIn = (s: ReviewString): boolean => s.contexts.length > 0;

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
					? !recordedIn(s)
					: f === "flagged"
						? s.flags.length > 0
						: f === "changed"
							? s.before !== undefined
							: true,
		)
		.filter(
			(s) =>
				!q ||
				s.preview.toLowerCase().includes(q) ||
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
		? `Recorded ${new Date(state.recordedAt).toLocaleString()}; ${state.strings.filter((s) => !recordedIn(s)).length} strings not in any recording (Not recorded lists them).`
		: "No recording: run npm run strings:record to see the strings where they show.";
	const flagged = state.strings.reduce((n, s) => n + s.flags.length, 0);
	progress.innerHTML =
		`${approved} of ${total} approved` +
		(flagged
			? ` · <span class="flag-count">⚑ ${flagged} flagged</span>`
			: "") +
		`<div class="bar"><span style="width:${total ? (100 * approved) / total : 0}%"></span></div>` +
		`<small>${escapeHtml(recorded)}</small>`;
}

/** A key's part as words: `customCommands` → `custom commands`. */
function words(part: string): string {
	return part
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/_/g, " ")
		.toLowerCase();
}

/** A heading for a key's area or section: `which.welcome` → `Which › welcome`. */
function heading(path: string): string {
	const w = path.split(".").map(words).join(" › ");
	return w.charAt(0).toUpperCase() + w.slice(1);
}

/**
 * Whether the list shows area `a`'s strings: while searching, while it isn't folded, and
 * while the current string is in it.
 */
function isOpen(a: Area<ReviewString>): boolean {
	return (
		search.value.trim() !== "" ||
		!folded.has(a.group) ||
		a.sections.some((x) => x.strings.some((s) => s.key === current?.key))
	);
}

/**
 * The list: each area under its heading (pressed, it folds), and in it each section of
 * keys (`rule.which`) under a smaller one, the area's own strings and the functions and
 * values beside its catalog first (order.ts). Each row is the string's text as it shows,
 * one with flagged examples marked, their notes in its title.
 */
function drawList(): void {
	const rows: string[] = [];
	for (const area of layout(shown())) {
		const { group } = area;
		const inArea = area.sections.flatMap((x) => x.strings);
		const waiting = inArea.filter((s) => s.status === "waiting").length;
		const open = isOpen(area);
		rows.push(
			`<button class="s-group${open ? "" : " folded"}" data-group="${escapeHtml(group)}"><span class="chev">${open ? "▾" : "▸"}</span>${escapeHtml(heading(group))}<small>${waiting ? `${waiting} waiting · ` : ""}${inArea.length}</small></button>`,
		);
		if (!open) continue;
		for (const { section, strings } of area.sections) {
			if (section === "@")
				rows.push(`<div class="s-section">Shared by its strings</div>`);
			else if (section)
				rows.push(
					`<div class="s-section">${escapeHtml(heading(section))}</div>`,
				);
			for (const s of strings) {
				const cls = [
					"s-row",
					s.status,
					recordedIn(s) ? "" : "unseen",
					s.flags.length ? "flagged" : "",
					s.key === current?.key ? "current" : "",
				].join(" ");
				const name = s.key.includes("@")
					? s.key.slice(s.key.indexOf("@") + 1)
					: s.key.split(".").at(-1)!;
				const title = [
					s.key,
					...s.flags.map((f) => `⚑ ${f.note}`),
				].join("\n");
				rows.push(
					`<button class="${cls}" data-key="${escapeHtml(s.key)}" title="${escapeHtml(title)}"><span class="dot"></span><span class="t">${escapeHtml(s.preview) || "<i>(no text)</i>"}</span>${s.flags.length ? '<span class="flag-mark">⚑</span>' : ""}<span class="k">${escapeHtml(words(name))}</span></button>`,
				);
			}
		}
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
		case "presence":
			return `<div class="surface member-list"><div class="ml-head">Online — 1</div><div class="ml-member"><div class="avatar" style="background:${avatarColor(BOT_NAME)}">${escapeHtml(BOT_NAME.slice(0, 1).toUpperCase())}<span class="ml-status"></span></div><div class="ml-who"><div class="ml-name">${escapeHtml(BOT_NAME)}<span class="app-tag">APP</span></div><div class="ml-activity">Watching <b>${escapeHtml(c.presence.name)}</b></div></div></div></div>`;
		case "audit":
			return `<div class="surface audit-log"><div class="al-entry"><div class="avatar" style="background:${avatarColor(BOT_NAME)}">${escapeHtml(BOT_NAME.slice(0, 1).toUpperCase())}</div><div><div><b>${escapeHtml(BOT_NAME)}</b> ${escapeHtml(c.audit.action)}</div><div class="al-reason">Reason: ${escapeHtml(c.audit.reason)}</div></div></div></div>`;
		case "channel": {
			const ch = c.channel;
			if (ch.isCategory)
				return `<div class="surface channel-view"><div class="cv-side"><div class="cv-category">⌄ ${escapeHtml(ch.name)}</div></div><div></div></div>`;
			return `<div class="surface channel-view"><div class="cv-side">${ch.category ? `<div class="cv-category">⌄ ${escapeHtml(ch.category)}</div>` : ""}<div class="cv-channel"><span class="cv-hash">#</span>${escapeHtml(ch.name)}</div></div><div class="cv-header"><span class="cv-hash">#</span><b>${escapeHtml(ch.name)}</b>${ch.topic ? `<span class="cv-topic">${inline(ch.topic, ctx)}</span>` : ""}</div></div>`;
		}
		case "website": {
			const w = c.website;
			if (w.sidebar)
				return `<div class="surface site"><nav class="site-side">${sidebarHtml(w.sidebar)}</nav></div>`;
			// top.gg's page of the bot: its description alone
			if (!w.title)
				return `<div class="surface site"><div class="site-where">top.gg</div><article class="site-page">${sitePageHtml(w.body)}</article></div>`;
			return `<div class="surface site"><div class="site-where">interpunct.info · ${escapeHtml(w.file.replace(/^pages\//, ""))}</div><article class="site-page"><h1>${escapeHtml(w.title)}</h1><p class="site-description">${escapeHtml(w.description)}</p>${sitePageHtml(w.body)}</article></div>`;
		}
	}
}

/** A user's message, as the UI's renderer takes it. */
function userMessage(user: string, content: string): ViewMessage {
	return {
		...viewOf({
			content,
			embeds: [],
			components: [],
			flags: 0,
			attachments: [],
		}),
		author: { id: "user", name: user, bot: false },
	};
}

/**
 * What came before a context, drawn above it: the bot's message a user pressed on, the
 * user's message or command, a join; dimmed, its strings not marked.
 */
function drawBefore(c: Context): string {
	const ctx: RenderContext = { names: c.names as Names, me: "me" };
	const parts = (c.before ?? []).map((b) => {
		switch (b.kind) {
			case "bot":
				return renderMessage(viewOf(b.message), ctx);
			case "said":
				return renderMessage(userMessage(b.user, b.content), ctx);
			case "used":
				return `<div class="before-line">↱ <b>${escapeHtml(b.user)}</b> used <code>${escapeHtml(b.command)}</code></div>`;
			case "pressed":
				return `<div class="before-line">↱ <b>${escapeHtml(b.user)}</b> ${escapeHtml(b.what)}</div>`;
			case "reacted":
				return `<div class="before-line">↱ <b>${escapeHtml(b.user)}</b> reacted with ${escapeHtml(b.emoji)}</div>`;
			case "joined":
				return `<div class="before-line">→ <b>${escapeHtml(b.user)}</b> joined the server</div>`;
			case "left":
				return `<div class="before-line">← <b>${escapeHtml(b.user)}</b> left the server</div>`;
		}
	});
	return parts.length ? `<div class="before">${parts.join("")}</div>` : "";
}

/**
 * The contexts to show for `s` (indexes): the pinned one, the flagged ones, then different
 * tests' first.
 */
function contextsFor(s: ReviewString): number[] {
	const seen = new Set<string>();
	const flagged = new Set(s.flags.flatMap((f) => f.context ?? []));
	const first: number[] = [];
	const rest: number[] = [];
	for (const i of s.contexts) {
		if (i === pinned || flagged.has(i)) continue;
		const label = state.contexts[i]!.label;
		(seen.has(label) ? rest : first).push(i);
		seen.add(label);
	}
	return [
		...(pinned !== undefined && s.contexts.includes(pinned)
			? [pinned]
			: []),
		...[...flagged].filter((i) => i !== pinned),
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
		drawContext(mapShown(drawn, liftMarks) as Context) + linksIn(drawn),
		new Set(keysShown(s).map(placeOf)),
	);
}

/**
 * The links in a drawn context that have strings in them (a reason in a link's query),
 * each under it as where its button goes, its query read as the page it opens reads it.
 */
function linksIn(drawn: unknown): string {
	const out: string[] = [];
	const walk = (v: unknown) => {
		if (Array.isArray(v)) return v.forEach(walk);
		if (typeof v !== "object" || v == null) return;
		const o = v as Record<string, unknown>;
		if (typeof o.url === "string" && o.url.includes(START)) {
			let url = o.url;
			try {
				url = decodeURIComponent(url);
			} catch {
				// shown as it is
			}
			const label = typeof o.label === "string" ? o.label : "A link";
			out.push(
				`<div class="before-line">↳ <b>${escapeHtml(label)}</b> opens ${escapeHtml(url)}</div>`,
			);
		}
		Object.values(o).forEach(walk);
	};
	walk(drawn);
	return out.join("");
}

/** The keys whose text is `s`'s: its own, or the entries that use it. */
function keysShown(s: ReviewString): string[] {
	return s.usedBy ?? [s.key];
}

/** A context's trees, at their paths in what drawContext draws. */
function placed(c: Context, trees: readonly PlacedTree[]): PlacedTree[] {
	// each draws the field its kind names (a command list, Context["command"])
	const field = {
		message: "message",
		modal: "modal",
		choices: "choices",
		command: "command",
		presence: "presence",
		audit: "audit",
		channel: "channel",
		website: "website",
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
			'<div class="s-hint">None of the tests made the bot send this string. If the bot can send it, a scenario test that makes it shows it here; if nothing can, delete it.</div>';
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
		const ex = exampleAt(state.contexts, s.contexts, i);
		return `<div class="context${flagOf(s, ex) ? " flagged" : ""}" data-context="${i}"><div class="context-label">${escapeHtml(c.label || "when the bot starts (commands)")}</div>${flagHtml(s, ex, false)}<div class="context-body">${drawBefore(c)}${drawMarked(c, res.trees[at] ?? c.trees, s)}</div></div>`;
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
	if (s.before) {
		const why = s.before.why
			? ` <span class="why">${escapeHtml(s.before.why)}</span>`
			: "";
		lines.push(
			s.before.source
				? `Changed since <code>${escapeHtml(state.since ?? "")}</code>:${why}<pre class="was">${escapeHtml(s.before.source)}</pre><button class="btn btn-plain" id="put-back" title="Put the code from then in the editor, to save or approve">Put back</button>`
				: `New since <code>${escapeHtml(state.since ?? "")}</code>.${why}`,
		);
	}
	meta.innerHTML = lines.map((l) => `<div>${l}</div>`).join("");
}

/** The flag of `s`'s example `at`, if it has one. */
function flagOf(s: ReviewString, at: ExampleAt): ExampleFlag | undefined {
	return s.flags.find((f) => f.test === at.test && f.n === at.n);
}

/**
 * An example's flag: its note to come back to, with Edit and Clear, or a button to flag it;
 * `editing`, a box to write the note in. A flag whose example is no longer recorded shows
 * the test and the text it had.
 */
function flagHtml(s: ReviewString, at: ExampleAt, editing: boolean): string {
	const flag = flagOf(s, at);
	const data = `data-test="${escapeHtml(at.test)}" data-n="${at.n}"`;
	const gone =
		flag && flag.context === undefined
			? `<div class="flag-gone">No longer recorded: ${escapeHtml(flag.test || "when the bot starts (commands)")}<blockquote>${escapeHtml(flag.text)}</blockquote></div>`
			: "";
	if (editing)
		return `<div class="ex-flag editing" ${data}>${gone}<textarea class="flag-text" rows="2" placeholder="What to come back to this example for: needs rework in the code, the form loses what was typed…"></textarea><button class="btn btn-primary flag-save" title="Enter">Save flag</button><button class="btn btn-plain flag-cancel" title="Escape">Cancel</button></div>`;
	if (!flag)
		return `<div class="ex-flag" ${data}><button class="btn btn-plain flag-edit" title="Note an issue with this example to come back to">⚑ Flag</button></div>`;
	return `<div class="ex-flag flagged" ${data}>${gone}<span class="flag-note">⚑ ${escapeHtml(flag.note)}</span><button class="btn btn-plain flag-edit">Edit</button><button class="btn btn-plain flag-clear">Clear flag</button></div>`;
}

/** The current string's flags whose examples are no longer recorded, above its code. */
function drawGoneFlags(): void {
	const s = current;
	flagEl.innerHTML = s
		? s.flags
				.filter((f) => f.context === undefined)
				.map((f) => flagHtml(s, f, false))
				.join("")
		: "";
}

/** Draw example flag `el` again, as a box to write its note in if `editing`. */
function redrawFlag(el: HTMLElement, editing: boolean): void {
	const s = current;
	if (!s) return;
	el.outerHTML = flagHtml(s, atOf(el), editing);
	if (!editing) return;
	const box = flagElOf(atOf(el))?.querySelector<HTMLTextAreaElement>(
		".flag-text",
	);
	if (!box) return;
	box.value = flagOf(s, atOf(el))?.note ?? "";
	box.focus();
}

function atOf(el: HTMLElement): ExampleAt {
	return { test: el.dataset.test ?? "", n: Number(el.dataset.n) };
}

/** Example `at`'s flag on the page, among the contexts or the gone flags. */
function flagElOf(at: ExampleAt): HTMLElement | undefined {
	return [...document.querySelectorAll<HTMLElement>(".ex-flag")].find(
		(el) => el.dataset.test === at.test && Number(el.dataset.n) === at.n,
	);
}

/**
 * Flag the current string's example `el` with `text` (strings/flags.txt); a blank text
 * clears its flag. The flag keeps the example's text, to know it by once it isn't recorded.
 */
async function saveFlag(el: HTMLElement, text: string): Promise<void> {
	const s = current;
	if (!s) return;
	const at = atOf(el);
	const was = flagOf(s, at);
	const drawn = el
		.closest(".context")
		?.querySelector<HTMLElement>(".context-body")
		?.innerText.replace(/\s+/g, " ")
		.trim();
	const request: FlagRequest = {
		key: s.key,
		...at,
		note: text,
		text: (drawn ?? was?.text ?? "").slice(0, 300),
	};
	await fetch("/api/flag", {
		method: "POST",
		body: JSON.stringify(request),
	});
	const context = was
		? was.context
		: Number(el.closest<HTMLElement>(".context")?.dataset.context);
	s.flags = s.flags.filter((f) => f !== was);
	if (text.trim())
		s.flags.push({
			...at,
			note: text.trim(),
			text: request.text,
			...(context !== undefined && !Number.isNaN(context)
				? { context }
				: {}),
		});
	drawProgress();
	drawList();
	if (current !== s) return;
	el.closest(".context")?.classList.toggle("flagged", !!text.trim());
	if (was && was.context === undefined && !text.trim()) drawGoneFlags();
	else redrawFlag(el, false);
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
		drawGoneFlags();
		textArea.value = current.source;
		fitEditor();
		void drawContexts();
		history.replaceState(null, "", `#${current.key}`);
	}
	drawList();
}

/** The string after the current one in the list, as it shows. */
function nextId(): string | undefined {
	return nextKey(layout(shown()), isOpen, current?.key);
}

async function load(): Promise<void> {
	state = (await (await fetch("/api/state")).json()) as ReviewState;
	$("show-changed").hidden = state.since === undefined;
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
	const target = e.target as HTMLElement;
	const group = target.closest<HTMLElement>(".s-group")?.dataset.group;
	if (group !== undefined) {
		if (folded.has(group)) folded.delete(group);
		else folded.add(group);
		localStorage.setItem("review-folded", JSON.stringify([...folded]));
		drawList();
		return;
	}
	const row = target.closest<HTMLElement>(".s-row");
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
/** The flag buttons and note boxes, by the examples and above the code. */
function onFlagClick(e: MouseEvent): void {
	const button = (e.target as HTMLElement).closest("button");
	const el = button?.closest<HTMLElement>(".ex-flag");
	if (!button || !el) return;
	e.stopPropagation();
	if (button.classList.contains("flag-edit")) redrawFlag(el, true);
	else if (button.classList.contains("flag-cancel")) redrawFlag(el, false);
	else if (button.classList.contains("flag-clear")) void saveFlag(el, "");
	else if (button.classList.contains("flag-save"))
		void saveFlag(
			el,
			el.querySelector<HTMLTextAreaElement>(".flag-text")!.value,
		);
}
function onFlagKey(e: KeyboardEvent): void {
	const box = e.target as HTMLElement;
	const el = box.closest<HTMLElement>(".ex-flag");
	if (!box.classList.contains("flag-text") || !el) return;
	if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
		e.preventDefault();
		void saveFlag(el, (box as HTMLTextAreaElement).value);
	} else if (e.key === "Escape") redrawFlag(el, false);
}
for (const el of [flagEl, contextsEl]) {
	el.addEventListener("click", onFlagClick, true);
	el.addEventListener("keydown", onFlagKey);
}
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
// Put back: the code before the change, in the editor
meta.addEventListener("click", (e) => {
	if (!(e.target as HTMLElement).closest("#put-back") || !current?.before)
		return;
	textArea.value = current.before.source;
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
select(decodeURIComponent(location.hash.slice(1)) || nextId());
