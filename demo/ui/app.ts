// The demo UI: a Discord-like client for the fake Discord(s) the demo server runs. It
// shows the server's state and turns what the user does into flow steps (flow.ts) that the
// server runs as the gateway events and interactions Discord would send. With two sides
// (before/after) both are shown next to each other and actions go to both.

import {
	allComponents,
	COMPONENT,
	findButton,
	FLAG,
	type ViewMessage,
} from "../flow/view.ts";
import type { MessageRef, Step } from "../flow/flow.ts";
import { optionsAt, OPTION, type OptionDef } from "../flow/slash.ts";
import type {
	ClientMessage,
	DemoState,
	ServerMessage,
	SideState,
} from "../protocol.ts";
import { escapeHtml } from "./markdown.ts";
import { animate, clearChatBoxes } from "./playback.ts";
import {
	avatarColor,
	buttonLabels,
	renderMessages,
	renderModal,
	type RenderContext,
} from "./render.ts";
import { editorLink, namesIn } from "./share.ts";

let state: DemoState | undefined;
let me = "";
let channelKey = "";
let mirror = true;
/** the pane the chat box you type in is in (the others show one to animate) */
let docked = -1;
/** the animation of the move about to run; Next step during it finishes it */
let anim: AbortController | undefined;
/** playing the flow (here: the server runs one move at a time) */
let playing = false;
/** waiting for the state to show something */
const waiters: (() => boolean)[] = [];
let logSide = 0;
const logKinds = new Set(["step", "error", "rest", "gateway", "bot"]);
/** dismissed ephemeral messages */
const hidden = new Set<string>();
/** the modal on screen in each pane: side → "user:custom_id" */
const modalShown = new Map<number, string>();
/** slash command being filled in */
let slash:
	{ name: string; path: string[]; values: Map<string, string> } | undefined;
const drawn = new Map<string, string>();

const $ = <T extends HTMLElement = HTMLElement>(sel: string) =>
	document.querySelector<T>(sel)!;

// ---------------------------------------------------------------- server

const ws = new WebSocket(`ws://${location.host}/ws`);
const pendingAutocomplete = new Map<
	number,
	(choices: { name: string; value: string | number }[]) => void
>();
let nextId = 1;

function send(m: ClientMessage): void {
	ws.send(JSON.stringify(m));
}

ws.addEventListener("message", (e) => {
	const m = JSON.parse(e.data as string) as ServerMessage;
	if (m.type === "state") {
		state = m.state;
		if (!state.users.includes(me))
			me = state.users.includes("member") ? "member" : state.users[0]!;
		render();
		for (let i = waiters.length - 1; i >= 0; i--)
			if (waiters[i]!()) waiters.splice(i, 1);
	} else if (m.type === "autocomplete") {
		pendingAutocomplete.get(m.id)?.(m.choices);
		pendingAutocomplete.delete(m.id);
	}
});
ws.addEventListener("close", () => {
	$("#status").textContent = "disconnected: is npm run demo still running?";
	$("#status").classList.add("bad");
});

/** Run a user action as a flow step (on both sides, or the one acted on). */
function act(step: Step, side?: number): void {
	send({
		type: "step",
		step: { as: me, in: channelKey, ...step },
		...(!mirror ? { side: side ?? Math.max(docked, 0) } : {}),
	});
}

// ---------------------------------------------------------------- reading the state

function sideAt(i: number): SideState {
	return state!.sides[i]!;
}

function memberId(s: SideState, name = me): string {
	return s.members.find((m) => m.name === name)?.id ?? "";
}

function channelOf(s: SideState) {
	return s.channels.find((c) => c.key === channelKey);
}

/** The channel's messages `me` sees on side `i`, oldest first. */
function visible(i: number): ViewMessage[] {
	const s = sideAt(i);
	const ch = channelOf(s);
	const id = memberId(s);
	if (!ch) return [];
	return s.messages.filter(
		(m) =>
			m.channelId === ch.id && (!m.ephemeralFor || m.ephemeralFor === id),
	);
}

function ctxFor(s: SideState): RenderContext {
	return { names: s.names, me: memberId(s) };
}

function message(i: number, id: string): ViewMessage | undefined {
	return sideAt(i).messages.find((m) => m.id === id);
}

/**
 * Which message a step acts on, so the other side picks the same one: nothing when it's
 * the newest one that has what the step needs (the runner's default), else its position.
 */
function refFor(
	i: number,
	id: string,
	has: (m: ViewMessage) => boolean,
): { on?: MessageRef } {
	const list = visible(i).reverse();
	if (list.find(has)?.id === id) return {};
	return { on: { last: list.findIndex((m) => m.id === id) + 1 } };
}

/** "@member", "#general", "@Admin" and ":emoji:" as the flow's templates. */
function toTemplates(text: string, s: SideState): string {
	const swaps: [string, string][] = [
		...s.members.map((m): [string, string] => [
			`@${m.name}`,
			`{${m.name}}`,
		]),
		...s.roles
			.filter((r) => r.name !== "@everyone")
			.map((r): [string, string] => [`@${r.name}`, `{@${r.name}}`]),
		...s.channels.map((c): [string, string] => [
			`#${c.name}`,
			`{#${c.key}}`,
		]),
		...s.emojis.map((e): [string, string] => [
			`:${e.name}:`,
			`{:${e.name}:}`,
		]),
	].sort((a, b) => b[0].length - a[0].length);
	let out = "";
	let rest = text;
	outer: while (rest) {
		for (const [from, to] of swaps)
			if (rest.startsWith(from) && !/\w/.test(rest[from.length] ?? "")) {
				out += to;
				rest = rest.slice(from.length);
				continue outer;
			}
		out += rest[0];
		rest = rest.slice(1);
	}
	return out;
}

// ---------------------------------------------------------------- drawing

/** Scroll boxes the user hasn't scrolled up in stay at the bottom as content arrives. */
const scrolledUp = new Set<string>();
document.addEventListener(
	"scroll",
	(ev) => {
		const box = ev.target as HTMLElement;
		if (!box.id) return;
		if (box.scrollHeight - box.scrollTop - box.clientHeight < 40)
			scrolledUp.delete(box.id);
		else scrolledUp.add(box.id);
	},
	true,
);
function stickToBottom(box: HTMLElement): void {
	if (!scrolledUp.has(box.id)) box.scrollTop = box.scrollHeight;
}

function draw(sel: string, html: string): void {
	if (drawn.get(sel) === html) return;
	drawn.set(sel, html);
	$(sel).innerHTML = html;
}

function render(): void {
	if (!state) return;
	const s0 = sideAt(0);
	if (
		!s0.channels.some((c) => c.key === channelKey && c.viewers.includes(me))
	)
		channelKey =
			s0.channels.find((c) => c.type !== 4 && c.viewers.includes(me))
				?.key ?? "";
	$("#status").textContent = state.sides
		.map((s) => `${s.label}: ${s.status === "ready" ? s.ref : s.status}`)
		.join(" · ");
	draw("#guild-name", escapeHtml(s0.guild?.name ?? "…"));
	renderChannels(s0);
	renderUsers(s0);
	const ch = channelOf(s0);
	draw(
		"#channel-header",
		ch
			? `<span class="hash">#</span>${escapeHtml(ch.name)}<span class="viewing">viewing as <b>${escapeHtml(me)}</b></span>`
			: "",
	);
	renderPanes();
	renderFlow();
	renderLog();
	renderModalIfAny();
	$("#composer-input").setAttribute(
		"placeholder",
		ch ? `Message #${ch.name}  (/ for commands)` : "",
	);
}

function renderChannels(s: SideState): void {
	const visibleChannels = s.channels.filter((c) => c.viewers.includes(me));
	const item = (c: SideState["channels"][number]) =>
		`<div class="channel${c.key === channelKey ? " active" : ""}" data-act="channel" data-key="${escapeHtml(c.key)}"><span class="hash">#</span>${escapeHtml(c.name)}</div>`;
	const top = visibleChannels.filter((c) => c.type !== 4 && !c.parentId);
	const categories = s.channels.filter((c) => c.type === 4);
	draw(
		"#channels",
		top.map(item).join("") +
			categories
				.map((cat) => {
					const inside = visibleChannels.filter(
						(c) => c.parentId === cat.id,
					);
					if (!inside.length) return "";
					return `<div class="category">${escapeHtml(cat.name)}</div>${inside.map(item).join("")}`;
				})
				.join(""),
	);
}

function renderUsers(s: SideState): void {
	draw(
		"#users",
		s.members
			.map(
				(m) =>
					`<button class="user${m.name === me ? " active" : ""}" data-act="user" data-name="${escapeHtml(m.name)}"><span class="avatar small" style="background:${avatarColor(m.name)}">${escapeHtml(m.name.slice(0, 1).toUpperCase())}</span><span class="user-name">${escapeHtml(m.name)}</span><span class="user-roles">${escapeHtml(
						[m.owner ? "owner" : "", ...m.roles]
							.filter((x) => x)
							.join(", ") || "no roles",
					)}</span></button>`,
			)
			.join(""),
	);
}

function renderPanes(): void {
	const sides = state!.sides;
	const panes = $("#panes");
	panes.classList.toggle("compare", sides.length > 1);
	if (panes.children.length !== sides.length) {
		drawn.forEach((_, k) => k.startsWith("#pane") && drawn.delete(k));
		panes.innerHTML = sides
			.map(
				(_, i) =>
					`<section class="pane" data-side="${i}"><div class="pane-head" id="pane-head-${i}"></div><div class="messages" id="pane-${i}"></div><div class="pane-composer" id="pane-composer-${i}"><div class="fake-input" id="pane-fake-${i}" data-act="dock" data-side="${i}"></div></div><div class="pane-modal" id="pane-modal-${i}" hidden></div></section>`,
			)
			.join("");
		dock(docked < 0 || docked >= sides.length ? sides.length - 1 : docked);
	}
	const ch = channelOf(sideAt(0));
	for (const box of document.querySelectorAll<HTMLElement>(".fake-input"))
		box.dataset.placeholder = ch ? `Message #${ch.name}` : "";
	sides.forEach((s, i) => {
		draw(
			`#pane-head-${i}`,
			sides.length > 1 || s.status !== "ready"
				? `<b>${escapeHtml(s.label)}</b> ${escapeHtml(s.ref)}${s.busy ? ' <span class="busy">bot working…</span>' : ""}${s.error ? ` <span class="bad">${escapeHtml(s.error)}</span>` : ""}`
				: s.busy
					? '<span class="busy">bot working…</span>'
					: "",
		);
		const msgs = visible(i);
		const before = drawn.get(`#pane-${i}`);
		draw(
			`#pane-${i}`,
			msgs.length
				? renderMessages(msgs, ctxFor(s), hidden)
				: `<div class="empty">No messages in this channel yet.</div>`,
		);
		if (before !== drawn.get(`#pane-${i}`)) stickToBottom($(`#pane-${i}`));
	});
}

/** Puts the chat box you type in into pane `i`. */
function dock(i: number): void {
	docked = i;
	const slot = document.getElementById(`pane-composer-${i}`);
	if (!slot) return;
	for (const s of document.querySelectorAll(".pane-composer"))
		s.classList.toggle("docked", s === slot);
	slot.append($("#composer-area"));
}

/** Resolves once `cond` holds for the state (checked on each state the server sends). */
function until(cond: () => boolean): Promise<void> {
	if (cond()) return Promise.resolve();
	return new Promise((resolve) =>
		waiters.push(() => {
			if (!cond()) return false;
			resolve();
			return true;
		}),
	);
}

/** The step a move runs: the side's path in a story's split. */
function stepOf(move: { beat: number; side: number }): Step | undefined {
	const row = state!.flow.steps[move.beat];
	if (!row) return undefined;
	if (!row.split) return row.step;
	const role =
		state!.sides.length === 2 && move.side === 0 ? "before" : "after";
	return row.split[role]?.step;
}

/**
 * Next step: the next move, animated on its side, then run. During an animation it
 * finishes the animation at once instead (the move then runs).
 */
async function nextMove(): Promise<void> {
	if (anim) {
		anim.abort();
		return;
	}
	const f = state?.flow;
	const move = f?.next;
	if (!f || !move || f.running || state!.recorded.length) return;
	const step = stepOf(move);
	const side = sideAt(move.side);
	// show what the step's user sees, where they act
	const as = step?.as ?? side.current?.as;
	const where = step?.in ?? side.current?.in;
	if (as && state!.users.includes(as)) me = as;
	const c = where && side.channels.find((x) => x.name === where);
	if (c) channelKey = c.key;
	drawn.clear();
	render();
	const ctrl = new AbortController();
	anim = ctrl;
	document.body.classList.add("animating");
	try {
		if (step)
			await animate(step, {
				side: move.side,
				messages: visible(move.side),
				names: side.names,
				signal: ctrl.signal,
				optionPrefix,
			});
	} finally {
		anim = undefined;
	}
	const ran = f.ran;
	send({ type: "next" });
	await until(() => state!.flow.ran > ran && !state!.flow.running);
	document.body.classList.remove("animating");
	clearChatBoxes();
	render();
}

async function play(): Promise<void> {
	if (playing) return;
	playing = true;
	render();
	while (playing && state?.flow.next && !state.recorded.length) {
		await nextMove();
		if (playing) await new Promise((r) => setTimeout(r, 500));
	}
	playing = false;
	render();
}

const ICON: Record<string, string> = {
	ok: "✓",
	fail: "✗",
	slow: "⌛",
	todo: "·",
};

function renderFlow(): void {
	const st = state!;
	const f = st.flow;
	const sideIcons = (i: number, only?: number) =>
		st.sides
			.map((s, j) => ({ s, j }))
			.filter(({ j }) => only === undefined || j === only)
			.map(({ s, j }) => {
				const r = s.results[i];
				const k = !r
					? "todo"
					: !r.ok
						? "fail"
						: r.timedOut
							? "slow"
							: "ok";
				const title = r
					? `${s.label}: ${r.ok ? "ok" : r.error} (${r.ms} ms, ${r.calls} REST calls)`
					: s.label;
				const next = f.next?.beat === i && f.next.side === j;
				return `<span class="st ${k}${next ? " next" : ""}" title="${escapeHtml(title)}">${ICON[k]}</span>`;
			})
			.join("");
	const done = !f.next;
	// a step done by hand puts the world somewhere the flow didn't plan for: only Restart
	const handled = st.recorded.length > 0;
	const stuck = done || handled;
	const at = f.next?.beat ?? f.steps.length;
	// a line marks where the flow is: the steps above it ran, the one below it runs next
	const divider = `<li class="divider" aria-label="next step"><span>${done ? "end" : "next"}</span></li>`;
	draw(
		"#flow-head",
		`<select id="flow-select"><option value=""${f.file ? "" : " selected"}>Playground (no steps)</option>${st.flows
			.map(
				(x) =>
					`<option value="${escapeHtml(x.file)}"${x.file === f.file ? " selected" : ""}>${escapeHtml(x.name)}</option>`,
			)
			.join("")}</select>
		${f.description ? `<p class="flow-description">${escapeHtml(f.description)}</p>` : ""}
		${f.steps.length ? "" : '<p class="hint">No scripted steps: use the server as any of the users.</p>'}`,
	);
	draw(
		"#flow-steps",
		f.steps.length
			? f.steps
					.map((s, i) => {
						const text = (t: { text: string; note?: string }) =>
							`${escapeHtml(t.text)}${t.note ? `<small>${escapeHtml(t.note)}</small>` : ""}`;
						const row = (body: string, cls = "") =>
							`${i === at ? divider : ""}<li class="${i < at ? "ran" : ""}${cls}">${body}</li>`;
						if (!s.split)
							return row(
								`<span class="icons">${sideIcons(i)}</span><span>${text(s)}</span>`,
								s.kind === "expect" ? " check" : "",
							);
						// a user story's two paths: the left side plays "before" (with two sides)
						const two = st.sides.length === 2;
						const path = (role: "before" | "after") => {
							const p = s.split![role];
							const side =
								role === "before"
									? two
										? 0
										: -1
									: st.sides.length - 1;
							return `<div class="path ${role}${p ? "" : " waits"}"><span class="icons">${side < 0 ? '<span class="st todo">–</span>' : sideIcons(i, side)}</span><span><b>${role}</b> ${p ? text(p) : "<small>(waits)</small>"}</span></div>`;
						};
						return row(
							(s.note
								? `<div class="split-note">${escapeHtml(s.note)}</div>`
								: "") +
								path("before") +
								path("after"),
							" split",
						);
					})
					.join("") + (done ? divider : "")
			: "",
	);
	draw(
		"#flow-buttons",
		`<button data-act="reset" title="A new world, back at the first step">⟲ Restart</button>
		<button data-act="next"${stuck ? " disabled" : ""}>Next step</button>
		${playing ? '<button data-act="pause">Pause</button>' : `<button data-act="play"${stuck ? " disabled" : ""}>Play</button>`}
		${handled && !done ? '<p class="hint">You acted by hand: Restart to play the flow again.</p>' : ""}`,
	);
	draw(
		"#flow-extra",
		`<h3>Latency</h3>
		<div class="latency"><label>REST <input id="rest-ms" type="number" min="0" value="${st.latency.restMs}"> ms</label><label>gateway <input id="gateway-ms" type="number" min="0" value="${st.latency.gatewayMs}"> ms</label><button data-act="latency">Set</button></div>
		${st.sides.length > 1 ? `<label class="mirror"><input type="checkbox" id="mirror"${mirror ? " checked" : ""}> actions go to both sides</label>` : ""}
		<h3>Recorded</h3>
		<p class="hint">${st.recorded.length} step${st.recorded.length === 1 ? "" : "s"} since the world was built.</p>
		<div class="buttons"><button data-act="copy-flow"${st.recorded.length ? "" : " disabled"}>Copy as a flow</button><button data-act="download-flow"${st.recorded.length ? "" : " disabled"}>Download</button></div>`,
	);
	// keep the line in view inside the step list (only the list scrolls, not the panel)
	const list = $("#flow-steps");
	const line = list.querySelector<HTMLElement>("li.divider");
	if (line) {
		const top = line.offsetTop - list.offsetTop;
		if (
			top < list.scrollTop ||
			top > list.scrollTop + list.clientHeight - 40
		)
			list.scrollTop = Math.max(0, top - list.clientHeight / 3);
	}
}

function renderLog(): void {
	const st = state!;
	const s = st.sides[logSide] ?? st.sides[0]!;
	const tabs =
		st.sides.length > 1
			? st.sides
					.map(
						(x, i) =>
							`<button class="${i === logSide ? "active" : ""}" data-act="log-side" data-side="${i}">${escapeHtml(x.label)}</button>`,
					)
					.join("")
			: "";
	const filters = ["step", "error", "rest", "gateway", "bot"]
		.map(
			(k) =>
				`<label><input type="checkbox" data-act="log-kind" value="${k}"${logKinds.has(k) ? " checked" : ""}>${k}</label>`,
		)
		.join("");
	draw("#log-head", `${tabs}<span class="filters">${filters}</span>`);
	draw(
		"#log-list",
		s.log
			.filter((e) => logKinds.has(e.kind))
			.slice(-200)
			.map(
				(e) =>
					`<div class="log ${e.kind}"><span class="t">${new Date(e.at).toLocaleTimeString("en-US", { hour12: false })}.${String(e.at % 1000).padStart(3, "0")}</span>${escapeHtml(e.text)}</div>`,
			)
			.join(""),
	);
	stickToBottom($("#log-list"));
}

function entities(s: SideState) {
	return {
		users: s.members.map((m) => m.name),
		roles: s.roles.filter((r) => r.name !== "@everyone").map((r) => r.name),
		channels: s.channels.filter((c) => c.type !== 4).map((c) => c.name),
		names: Object.fromEntries(
			[...s.members, ...s.roles, ...s.channels].map((x) => [
				x.id,
				x.name,
			]),
		),
	};
}

/** Each pane shows its own side's modal over its messages, so both sides' modals can be
 * compared and the flow controls stay usable. */
function renderModalIfAny(): void {
	state!.sides.forEach((s, i) => {
		const overlay = document.getElementById(`pane-modal-${i}`);
		if (!overlay) return;
		if (!Object.hasOwn(s.modals, me)) {
			overlay.hidden = true;
			overlay.innerHTML = "";
			modalShown.delete(i);
			return;
		}
		// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
		const modal = s.modals[me]!;
		const key = `${me}:${modal.custom_id}`;
		if (modalShown.get(i) === key) return;
		modalShown.set(i, key);
		overlay.innerHTML = renderModal(modal, entities(s), ctxFor(s));
		overlay
			.querySelector(".modal-close")
			?.insertAdjacentHTML(
				"beforebegin",
				'<span class="modal-tools"><button type="button" data-act="modal-json" data-op="copy">Copy JSON</button><button type="button" data-act="modal-json" data-op="edit">Open in editor</button></span>',
			);
		overlay.hidden = false;
		overlay.querySelector<HTMLElement>("input,textarea,select")?.focus();
	});
}

function hideModals(): void {
	for (const el of document.querySelectorAll<HTMLElement>(".pane-modal"))
		el.hidden = true;
}

// ---------------------------------------------------------------- popovers

function closePopover(): void {
	$("#popover").hidden = true;
	$("#popover").innerHTML = "";
}

function openPopover(anchor: HTMLElement, html: string): HTMLElement {
	const p = $("#popover");
	p.innerHTML = html;
	p.hidden = false;
	const r = anchor.getBoundingClientRect();
	const top = Math.min(r.bottom + 4, window.innerHeight - p.offsetHeight - 8);
	p.style.top = `${Math.max(8, top)}px`;
	p.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - p.offsetWidth - 8))}px`;
	return p;
}

const COMMON_EMOJI = [
	"👍",
	"❤️",
	"😂",
	"🎉",
	"✅",
	"❌",
	"📬",
	"🗑️",
	"🏅",
	"⭐",
];

function sideOf(el: HTMLElement): number {
	return Number(el.closest<HTMLElement>(".pane")?.dataset.side ?? 0);
}

function selectPopover(el: HTMLElement): void {
	const i = sideOf(el);
	const m = message(i, el.dataset.msg!);
	const sel = m
		? allComponents(m.components).find(
				(c) => c.custom_id === el.dataset.customId,
			)
		: undefined;
	if (!m || !sel) return;
	const s = sideAt(i);
	const e = entities(s);
	const choices: { label: string; description?: string }[] =
		sel.type === COMPONENT.STRING_SELECT
			? (sel.options ?? []).map((o) => ({
					label: o.label,
					...(o.description ? { description: o.description } : {}),
				}))
			: sel.type === COMPONENT.USER_SELECT
				? e.users.map((label) => ({ label }))
				: sel.type === COMPONENT.ROLE_SELECT
					? e.roles.map((label) => ({ label }))
					: sel.type === COMPONENT.CHANNEL_SELECT
						? e.channels.map((label) => ({ label }))
						: [...e.users, ...e.roles].map((label) => ({ label }));
	const many = (sel.max_values ?? 1) > 1;
	const p = openPopover(
		el,
		`<div class="popover-title">${escapeHtml(sel.placeholder ?? "Choose")}${many ? ` <small>(${sel.min_values ?? 1}–${sel.max_values})</small>` : ""}</div>${choices
			.map(
				(c) =>
					`<label class="option">${many ? `<input type="checkbox" value="${escapeHtml(c.label)}">` : ""}<span data-act="${many ? "" : "choose"}" data-value="${escapeHtml(c.label)}">${escapeHtml(c.label)}${c.description ? `<small>${escapeHtml(c.description)}</small>` : ""}</span></label>`,
			)
			.join(
				"",
			)}${many ? '<button class="btn btn-primary" data-act="choose-many">Choose</button>' : ""}`,
	);
	const done = (values: string[]) => {
		closePopover();
		act(
			{
				select: values,
				...(sel.placeholder ? { placeholder: sel.placeholder } : {}),
				...refFor(i, m.id, (v) =>
					allComponents(v.components).some(
						(c) =>
							c.type === sel.type &&
							(sel.placeholder === undefined ||
								c.placeholder === sel.placeholder),
					),
				),
			},
			i,
		);
	};
	p.onclick = (ev) => {
		const t = ev.target as HTMLElement;
		if (t.closest("[data-act=choose]"))
			done([t.closest<HTMLElement>("[data-act=choose]")!.dataset.value!]);
		if (t.closest("[data-act=choose-many]"))
			done(
				[...p.querySelectorAll<HTMLInputElement>("input:checked")].map(
					(x) => x.value,
				),
			);
	};
}

function reactionPopover(el: HTMLElement): void {
	const i = sideOf(el);
	const id = el.dataset.msg!;
	const custom = sideAt(i).emojis.map((e) => `:${e.name}:`);
	const p = openPopover(
		el,
		`<div class="popover-title">Add a reaction</div><div class="emoji-grid">${[
			...COMMON_EMOJI,
			...custom,
		]
			.map(
				(e) =>
					`<button data-emoji="${escapeHtml(e)}">${escapeHtml(e)}</button>`,
			)
			.join("")}</div>`,
	);
	p.onclick = (ev) => {
		const b = (ev.target as HTMLElement).closest<HTMLElement>(
			"[data-emoji]",
		);
		if (!b) return;
		closePopover();
		react(i, id, b.dataset.emoji!);
	};
}

function react(i: number, id: string, emoji: string): void {
	const k = visible(i)
		.reverse()
		.findIndex((m) => m.id === id);
	act({ react: emoji, on: { last: k + 1 } }, i);
}

function appsPopover(el: HTMLElement): void {
	const i = sideOf(el);
	const id = el.dataset.msg!;
	const cmds = state!.commands.filter((c) => c.type === 3);
	const p = openPopover(
		el,
		`<div class="popover-title">Apps</div>${
			cmds.length
				? cmds
						.map(
							(c) =>
								`<button class="option" data-cmd="${escapeHtml(c.name)}">${escapeHtml(c.name)}</button>`,
						)
						.join("")
				: '<p class="hint">The bot has no message commands.</p>'
		}`,
	);
	p.onclick = (ev) => {
		const j = (ev.target as HTMLElement).closest<HTMLElement>(
			"[data-json]",
		);
		const msg = message(i, id);
		if (j && msg) {
			closePopover();
			share(i, messagePayload(msg), j.dataset.json!);
			return;
		}
		const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-cmd]");
		if (!b) return;
		closePopover();
		const k = visible(i)
			.reverse()
			.findIndex((m) => m.id === id);
		act({ menu: b.dataset.cmd!, on: { last: k + 1 } }, i);
	};
}

// ---------------------------------------------------------------- the editor

/** A message as the JSON a bot sends (what the editor, demo/ui/editor.ts, takes). */
function messagePayload(m: ViewMessage): object {
	return {
		...(m.content ? { content: m.content } : {}),
		...(m.embeds.length ? { embeds: m.embeds } : {}),
		...(m.components.length ? { components: m.components } : {}),
		flags:
			m.flags & (FLAG.V2 | FLAG.EPHEMERAL | FLAG.SUPPRESS_NOTIFICATIONS),
	};
}

/** A message's Copy JSON and Open in editor. */
function jsonPopover(el: HTMLElement): void {
	const i = sideOf(el);
	const m = message(i, el.dataset.msg!);
	if (!m) return;
	const p = openPopover(
		el,
		'<button class="option" data-json="copy">Copy JSON</button><button class="option" data-json="edit">Open in editor</button>',
	);
	p.onclick = (ev) => {
		const b = (ev.target as HTMLElement).closest<HTMLElement>(
			"[data-json]",
		);
		if (!b) return;
		closePopover();
		share(i, messagePayload(m), b.dataset.json!);
	};
}

/** Copies a message or modal's JSON ("copy"), or opens it in the editor ("edit"). */
function share(i: number, doc: object, how: string): void {
	const json = JSON.stringify(doc, null, 2);
	if (how === "edit") {
		window.open(
			editorLink({ doc, names: namesIn(json, sideAt(i).names) }),
			"_blank",
		);
		return;
	}
	navigator.clipboard.writeText(json).then(
		() => toast("Copied the JSON."),
		() => toast("Couldn't copy: the browser refused."),
	);
}

function toast(text: string): void {
	const el = document.createElement("div");
	el.className = "toast";
	el.textContent = text;
	document.body.append(el);
	setTimeout(() => el.remove(), 2000);
}

// ---------------------------------------------------------------- slash commands

/** "#" for a slash command's channel option, "@" for a user, role or mentionable one. */
function optionPrefix(slashName: string, option: string): string {
	const [name, ...path] = slashName.split(" ");
	const cmd = slashCommands().find((c) => c.name === name);
	if (!cmd) return "";
	try {
		const t = optionsAt(cmd, path).find((o) => o.name === option)?.type;
		return t === OPTION.CHANNEL
			? "#"
			: t === OPTION.USER || t === OPTION.ROLE || t === OPTION.MENTIONABLE
				? "@"
				: "";
	} catch {
		return "";
	}
}

function slashCommands() {
	return state!.commands.filter((c) => (c.type ?? 1) === 1);
}

function renderSuggestions(): void {
	const text = $<HTMLInputElement>("#composer-input").value;
	const box = $("#suggestions");
	if (!text.startsWith("/") || slash) {
		box.hidden = true;
		return;
	}
	const word = text.slice(1).split(/\s/)[0]!.toLowerCase();
	const list = slashCommands()
		.filter((c) => c.name.startsWith(word))
		.slice(0, 12);
	box.hidden = list.length === 0;
	box.innerHTML = list
		.map(
			(c) =>
				`<button class="suggestion" data-act="pick-command" data-name="${escapeHtml(c.name)}"><b>/${escapeHtml(c.name)}</b><span>${escapeHtml(c.description ?? "")}</span></button>`,
		)
		.join("");
}

function optionInput(o: OptionDef, value: string, s: SideState): string {
	const name = `data-option="${escapeHtml(o.name)}"`;
	const pick = (list: string[], prefix: string) =>
		`<select ${name}><option value=""></option>${list
			.map(
				(n) =>
					`<option value="${escapeHtml(n)}"${n === value ? " selected" : ""}>${prefix}${escapeHtml(n)}</option>`,
			)
			.join("")}</select>`;
	const e = entities(s);
	if (o.choices)
		return `<select ${name}><option value=""></option>${o.choices
			.map(
				(c) =>
					`<option value="${escapeHtml(c.name)}"${c.name === value ? " selected" : ""}>${escapeHtml(c.name)}</option>`,
			)
			.join("")}</select>`;
	switch (o.type) {
		case OPTION.BOOLEAN:
			return `<select ${name}><option value=""></option><option${value === "true" ? " selected" : ""}>true</option><option${value === "false" ? " selected" : ""}>false</option></select>`;
		case OPTION.USER:
			return pick(e.users, "@");
		case OPTION.ROLE:
			return pick(e.roles, "@");
		case OPTION.CHANNEL:
			return pick(e.channels, "#");
		case OPTION.MENTIONABLE:
			return pick([...e.users, ...e.roles], "@");
		case OPTION.INTEGER:
		case OPTION.NUMBER:
			return `<input ${name} type="number" value="${escapeHtml(value)}">`;
		case OPTION.ATTACHMENT:
			return `<span class="hint">attachments aren't supported in the demo</span>`;
		default:
			return `<input ${name} type="text" value="${escapeHtml(value)}"${o.autocomplete ? ' data-autocomplete="1" autocomplete="off"' : ""}><div class="ac-list" data-for="${escapeHtml(o.name)}"></div>`;
	}
}

function renderSlashForm(): void {
	const box = $("#slash-form");
	if (!slash) {
		box.hidden = true;
		box.innerHTML = "";
		return;
	}
	const cmd = slashCommands().find((c) => c.name === slash!.name);
	if (!cmd) return;
	const s = sideAt(0);
	let defs: OptionDef[];
	try {
		defs = optionsAt(cmd, slash.path);
	} catch {
		slash.path = [];
		defs = cmd.options ?? [];
	}
	const subs = defs.filter(
		(o) =>
			o.type === OPTION.SUB_COMMAND ||
			o.type === OPTION.SUB_COMMAND_GROUP,
	);
	const head = `<div class="slash-title">/${escapeHtml([cmd.name, ...slash.path].join(" "))}<span>${escapeHtml(cmd.description ?? "")}</span></div>`;
	if (subs.length) {
		box.innerHTML = `${head}<div class="subs">${subs
			.map(
				(o) =>
					`<button class="suggestion" data-act="pick-sub" data-name="${escapeHtml(o.name)}"><b>${escapeHtml(o.name)}</b><span>${escapeHtml(o.description ?? "")}</span></button>`,
			)
			.join(
				"",
			)}</div><div class="buttons"><button data-act="slash-cancel">Cancel</button></div>`;
	} else {
		box.innerHTML = `${head}<div class="options">${defs
			.map(
				(o) =>
					`<label class="option-field"><span class="option-name">${escapeHtml(o.name)}${o.required ? '<span class="req">*</span>' : ""}</span><span class="option-description">${escapeHtml(o.description ?? "")}</span>${optionInput(o, slash!.values.get(o.name) ?? "", s)}</label>`,
			)
			.join(
				"",
			)}</div><div class="buttons"><button data-act="slash-cancel">Cancel</button><button class="btn-primary" data-act="slash-send">Send</button></div>`;
	}
	box.hidden = false;
	box.querySelector<HTMLElement>("input,select")?.focus();
}

let autocompleteTimer: ReturnType<typeof setTimeout> | undefined;
function autocomplete(input: HTMLInputElement): void {
	clearTimeout(autocompleteTimer);
	autocompleteTimer = setTimeout(() => {
		if (!slash) return;
		const id = nextId++;
		const values = Object.fromEntries([
			...slash.values,
			[input.dataset.option!, input.value],
		]);
		pendingAutocomplete.set(id, (choices) => {
			const list = document.querySelector<HTMLElement>(
				`.ac-list[data-for="${CSS.escape(input.dataset.option!)}"]`,
			);
			if (!list) return;
			list.innerHTML = choices
				.map(
					(c) =>
						`<button class="suggestion" data-act="ac-pick" data-option="${escapeHtml(input.dataset.option!)}" data-value="${escapeHtml(String(c.value))}"><b>${escapeHtml(c.name)}</b></button>`,
				)
				.join("");
		});
		send({
			type: "autocomplete",
			id,
			as: me,
			in: channelKey,
			command: slash.name,
			path: slash.path,
			options: values,
			focused: input.dataset.option!,
		});
	}, 250);
}

// ---------------------------------------------------------------- events

function readSlashValues(): void {
	if (!slash) return;
	for (const el of document.querySelectorAll<
		HTMLInputElement | HTMLSelectElement
	>("#slash-form [data-option]"))
		slash.values.set(el.dataset.option!, el.value);
}

function sendComposer(): void {
	const input = $<HTMLInputElement>("#composer-input");
	const text = input.value;
	if (!text.trim() || !state) return;
	if (text.startsWith("/")) {
		const name = text.slice(1).split(/\s/)[0]!;
		if (slashCommands().some((c) => c.name === name)) {
			slash = { name, path: [], values: new Map() };
			input.value = "";
			renderSuggestions();
			renderSlashForm();
			return;
		}
	}
	act({ send: toTemplates(text, sideAt(0)) });
	input.value = "";
	renderSuggestions();
}

function submitModal(form: HTMLFormElement): void {
	// field labels come from the bot's modal: a null-prototype object
	const answers = Object.create(null) as Record<
		string,
		string | boolean | string[]
	>;
	for (const el of form.querySelectorAll<
		HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
	>("[name]")) {
		const key = el.name;
		const type = Number(el.dataset.type);
		if (el instanceof HTMLSelectElement) {
			const v = [...el.selectedOptions]
				.map((o) => o.value)
				.filter((x) => x);
			if (v.length) answers[key] = el.multiple ? v : v[0]!;
			// emptied: say so, or the select would keep its defaults
			else if ([...el.options].some((o) => o.defaultSelected))
				answers[key] = [];
		} else if (el instanceof HTMLInputElement && el.type === "checkbox") {
			if (type === COMPONENT.CHECKBOX) answers[key] = el.checked;
			else if (el.checked)
				answers[key] = [
					...((answers[key] as string[]) ?? []),
					el.value,
				];
			else answers[key] ??= [];
		} else if (el instanceof HTMLInputElement && el.type === "radio") {
			if (el.checked) answers[key] = el.value;
		} else if (type === COMPONENT.FILE_UPLOAD) {
			const files = el.value
				.split(",")
				.map((f) => f.trim())
				.filter((f) => f);
			if (files.length) answers[key] = files;
		} else answers[key] = el.value;
	}
	hideModals();
	act({ submit: answers }, sideOf(form));
}

function clickButton(el: HTMLElement): void {
	const i = sideOf(el);
	const m = message(i, el.dataset.msg!);
	if (!m) return;
	const index = Number(el.dataset.index);
	const labels = buttonLabels(m);
	const text = labels[index - 1];
	const unique =
		text !== undefined &&
		text !== "" &&
		labels.filter((l) => l === text).length === 1;
	const has = (v: ViewMessage) =>
		unique
			? findButton(v, text) !== undefined
			: buttonLabels(v).length >= index;
	act({ click: unique ? text : index, ...refFor(i, m.id, has) }, i);
}

document.addEventListener("click", (ev) => {
	const t = ev.target as HTMLElement;
	if (!t.closest("#popover") && !t.closest("[data-act=open-select]"))
		closePopover();
	const el = t.closest<HTMLElement>("[data-act]");
	if (!el || !state) return;
	const d = el.dataset;
	switch (d.act) {
		case "channel":
			channelKey = d.key!;
			scrolledUp.clear();
			render();
			break;
		case "user":
			me = d.name!;
			modalShown.clear();
			render();
			break;
		case "click":
			clickButton(el);
			break;
		case "open-select":
			selectPopover(el);
			break;
		case "react":
			react(sideOf(el), d.msg!, d.emoji!);
			break;
		case "add-reaction":
			reactionPopover(el);
			break;
		case "apps":
			appsPopover(el);
			break;
		case "msg-json":
			jsonPopover(el);
			break;
		case "hide":
			ev.preventDefault();
			hidden.add(d.msg!);
			drawn.clear();
			render();
			break;
		case "spoiler":
			el.classList.add("revealed");
			break;
		case "modal-json": {
			const s = sideAt(sideOf(el));
			if (Object.hasOwn(s.modals, me))
				// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
				share(sideOf(el), s.modals[me]!, d.op!);
			break;
		}
		case "close-modal":
			hideModals();
			send({ type: "dismiss", as: me });
			break;
		case "reset":
			playing = false;
			anim?.abort();
			send({ type: "reset" });
			break;
		case "next":
			void nextMove();
			break;
		case "play":
			void play();
			break;
		case "pause":
			playing = false;
			render();
			break;
		case "dock":
			dock(Number(d.side));
			$<HTMLInputElement>("#composer-input").focus();
			break;
		case "latency":
			send({
				type: "latency",
				restMs: Number($<HTMLInputElement>("#rest-ms").value),
				gatewayMs: Number($<HTMLInputElement>("#gateway-ms").value),
			});
			break;
		case "copy-flow":
			navigator.clipboard.writeText(recordedFlow()).then(
				() => (el.textContent = "Copied"),
				() => (el.textContent = "Copy failed"),
			);
			break;
		case "download-flow": {
			const a = document.createElement("a");
			a.href = URL.createObjectURL(
				new Blob([recordedFlow()], { type: "application/json" }),
			);
			a.download = "recorded.json";
			a.click();
			// not right away: a browser may still be starting the download after click()
			const href = a.href;
			setTimeout(() => URL.revokeObjectURL(href), 10_000);
			break;
		}
		case "log-side":
			logSide = Number(d.side);
			render();
			break;
		case "log-kind": {
			const input = el as HTMLInputElement;
			if (input.checked) logKinds.add(input.value);
			else logKinds.delete(input.value);
			render();
			break;
		}
		case "pick-command":
			slash = { name: d.name!, path: [], values: new Map() };
			$<HTMLInputElement>("#composer-input").value = "";
			renderSuggestions();
			renderSlashForm();
			break;
		case "pick-sub":
			slash!.path.push(d.name!);
			renderSlashForm();
			break;
		case "slash-cancel":
			slash = undefined;
			renderSlashForm();
			break;
		case "slash-send": {
			readSlashValues();
			const s = slash!;
			const options = Object.fromEntries(
				[...s.values]
					.filter(([, v]) => v !== "")
					.map(([k, v]) => [k, toTemplates(v, sideAt(0))]),
			);
			slash = undefined;
			renderSlashForm();
			act({
				slash: [s.name, ...s.path].join(" "),
				...(Object.keys(options).length ? { options } : {}),
			});
			break;
		}
		case "ac-pick": {
			const input = document.querySelector<HTMLInputElement>(
				`#slash-form input[data-option="${CSS.escape(d.option!)}"]`,
			);
			if (input) input.value = d.value!;
			el.parentElement!.innerHTML = "";
			break;
		}
	}
});

document.addEventListener("change", (ev) => {
	const t = ev.target as HTMLElement;
	if (t.id === "flow-select")
		send({ type: "flow", file: (t as HTMLSelectElement).value });
	if (t.id === "mirror") mirror = (t as HTMLInputElement).checked;
});

document.addEventListener("input", (ev) => {
	const t = ev.target as HTMLInputElement;
	if (t.id === "composer-input") renderSuggestions();
	if (t.dataset.autocomplete) autocomplete(t);
});

document.addEventListener("submit", (ev) => {
	const form = ev.target as HTMLFormElement;
	ev.preventDefault();
	if (form.dataset.act === "submit-modal") submitModal(form);
	if (form.id === "composer") sendComposer();
});

document.addEventListener("keydown", (ev) => {
	if (ev.key === "Escape") {
		closePopover();
		if (slash) {
			slash = undefined;
			renderSlashForm();
		}
	}
});

function recordedFlow(): string {
	return JSON.stringify(
		{
			name: "Recorded",
			description: `Recorded in the demo on ${new Date().toISOString().slice(0, 10)}.`,
			world: state!.world,
			steps: state!.recorded,
		},
		null,
		"\t",
	);
}
