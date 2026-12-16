// The demo UI: a Discord-like client for the fake Discord(s) the demo server runs. It
// shows the server's state and turns what the user does into flow steps (format.ts) that the
// server runs as the gateway events and interactions Discord would send. With two sides
// (before/after) both are shown next to each other and actions go to both.

import {
	allComponents,
	type Component,
	CHANNEL,
	COMPONENT,
	findButton,
	FLAG,
	namePattern,
	typed,
	type ViewMessage,
} from "../../sim/flow/view.ts";
import {
	roleOf,
	stepKind,
	type MessageRef,
	type Step,
	type StepKind,
	type StepOf,
} from "../../sim/flow/format.ts";
import {
	COMMAND,
	mentionSigil,
	optionsAt,
	OPTION,
	type OptionDef,
} from "../../sim/flow/slash.ts";
import type {
	ClientMessage,
	DemoState,
	Move,
	ServerMessage,
	SideState,
	StepOutcome,
	StepView,
} from "../socket-messages.ts";
import { escapeHtml } from "./markdown.ts";
import {
	captionHint,
	moveText,
	nextStepLabel,
	paneHeadHtml,
	resultNote,
	type Caption,
} from "./captions.ts";
import {
	afterRun,
	animate,
	cleanUp,
	clearMarks,
	click as clickAt,
	setField,
	slashHtml,
	slashOptions,
	whileRunning,
} from "./playback.ts";
import {
	avatarColor,
	buttonLabels,
	renderMessages,
	renderModal,
	type RenderContext,
} from "./render.ts";
import { editorLink, namesIn } from "./share.ts";

/** The page's state: what the server last sent, and what the player and the panes are doing. */
type PageState = {
	/** what the server last sent */
	state: DemoState | undefined;
	/** the user the page acts as */
	me: string;
	channelKey: string;
	/** actions go to both sides */
	mirror: boolean;
	/** the pane the chat box you type in is in (the others show one to animate); -1 none yet */
	docked: number;
	/** the animation of the move about to run; Next step during it finishes it */
	anim: AbortController | undefined;
	/** playing the flow (here: the server runs one move at a time) */
	playing: boolean;
	/**
	 * Where the move is: its animation plays, then the server runs it, then it's done (the
	 * pane says so and Next step is ready).
	 */
	phase: "idle" | "animating" | "running";
	/** a move just finished: Next step pulses until it's pressed */
	justDone: boolean;
	/** each side's caption over its pane: the step it plays and how far it got */
	captions: Map<number, Caption>;
	/** a chat box draft the user took into the composer (so its box no longer shows it) */
	adopted: string;
	/** A jump to a step in flight: where to, and whether the server has started it. */
	jump: { to: number; started: boolean } | undefined;
	/** the form draft each pane last put in its form: side → JSON */
	formDraftShown: Map<number, string>;
	/** waiting for the state to show something */
	waiters: (() => boolean)[];
	/** the side whose log shows */
	logSide: number;
	/** dismissed ephemeral messages */
	hidden: Set<string>;
	/** the modal on screen in each pane: side → "user:custom_id" */
	modalShown: Map<number, string>;
	/** slash command being filled in */
	slash:
		| { name: string; path: string[]; values: Map<string, string> }
		| undefined;
	/** what each pane last drew, to skip drawing it again */
	drawn: Map<string, string>;
	/** autocomplete requests the server hasn't answered: id → what takes the choices */
	pendingAutocomplete: Map<
		number,
		(choices: { name: string; value: string | number }[]) => void
	>;
	/** the next autocomplete request's id */
	nextId: number;
	autocompleteTimer: ReturnType<typeof setTimeout> | undefined;
	/** the scroll boxes the user scrolled up in (the others follow new content) */
	scrolledUp: Set<string>;
};

/** The page's state as it starts. */
function createPageState(): PageState {
	return {
		state: undefined,
		me: "",
		channelKey: "",
		mirror: true,
		docked: -1,
		anim: undefined,
		playing: false,
		phase: "idle",
		justDone: false,
		captions: new Map(),
		adopted: "",
		jump: undefined,
		formDraftShown: new Map(),
		waiters: [],
		logSide: 0,
		hidden: new Set(),
		modalShown: new Map(),
		slash: undefined,
		drawn: new Map(),
		pendingAutocomplete: new Map(),
		nextId: 1,
		autocompleteTimer: undefined,
		scrolledUp: new Set(),
	};
}

const logKinds = new Set(["step", "error", "rest", "gateway", "bot"]);

const $ = <T extends HTMLElement = HTMLElement>(sel: string) =>
	document.querySelector<T>(sel)!;

// ---------------------------------------------------------------- server

const ws = new WebSocket(`ws://${location.host}/ws`);

function send(m: ClientMessage): void {
	ws.send(JSON.stringify(m));
}
ws.addEventListener("close", () => {
	$("#status").textContent = "disconnected: is npm run demo still running?";
	$("#status").classList.add("bad");
});

/** Run a user action as a flow step (on both sides, or the one acted on). */
function act(ui: PageState, step: Step, side?: number): void {
	send({
		type: "step",
		step: { as: ui.me, in: ui.channelKey, ...step },
		...(!ui.mirror ? { side: side ?? Math.max(ui.docked, 0) } : {}),
	});
}

// ---------------------------------------------------------------- reading the state

function sideAt(ui: PageState, i: number): SideState {
	return ui.state!.sides[i]!;
}

function memberId(ui: PageState, s: SideState, name = ui.me): string {
	return s.members.find((m) => m.name === name)?.id ?? "";
}

function channelOf(ui: PageState, s: SideState) {
	return s.channels.find((c) => c.key === ui.channelKey);
}

/** A side's steps in a row of the step list: one for a shared step, a pair's side's otherwise. */
function rowSteps(ui: PageState, row: number, side: number): StepView[] {
	return (
		ui.state!.flow.rows[row]?.[roleOf(side, ui.state!.sides.length)] ?? []
	);
}

/** The step a move runs, with the text the step list shows for it, and how many its side has in the row. */
function moveStep(
	ui: PageState,
	move: Move,
): (StepView & { count: number }) | undefined {
	const all = rowSteps(ui, move.row, move.side);
	const one = all[move.index];
	return one && { ...one, count: all.length };
}

/** The channel's messages `me` sees on side `i`, oldest first. */
function visible(ui: PageState, i: number): ViewMessage[] {
	const s = sideAt(ui, i);
	const ch = channelOf(ui, s);
	const id = memberId(ui, s);
	if (!ch) return [];
	return s.messages.filter(
		(m) =>
			m.channelId === ch.id && (!m.ephemeralFor || m.ephemeralFor === id),
	);
}

type ChannelRow = {
	key: string;
	name: string;
	type: number;
	category?: string;
	viewers: Set<string>;
	/** the sides that have it */
	sides: number[];
};

/** Every side's channels, by key: a channel only one side made is listed too. */
function allChannels(ui: PageState): ChannelRow[] {
	const rows = new Map<string, ChannelRow>();
	ui.state!.sides.forEach((s, i) => {
		for (const c of s.channels) {
			const category = c.parentId
				? s.channels.find((x) => x.id === c.parentId)?.name
				: undefined;
			const row = rows.get(c.key) ?? {
				key: c.key,
				name: c.name,
				type: c.type,
				...(category ? { category } : {}),
				viewers: new Set<string>(),
				sides: [],
			};
			for (const v of c.viewers) row.viewers.add(v);
			row.sides.push(i);
			rows.set(c.key, row);
		}
	});
	return [...rows.values()];
}

/** The channel a step names (a name, a key with templates, `*` for any text); a category only if asked. */
function channelNamed(
	ui: PageState,
	where: string,
	categories = false,
): ChannelRow | undefined {
	const re = namePattern(where);
	const rows = allChannels(ui).filter(
		(c) => categories || c.type !== CHANNEL.CATEGORY,
	);
	return (
		rows.findLast((c) => c.key === where || c.name === where) ??
		rows.findLast((c) => re.test(c.key) || re.test(c.name))
	);
}

function ctxFor(ui: PageState, s: SideState): RenderContext {
	return { names: s.names, me: memberId(ui, s) };
}

function message(
	ui: PageState,
	i: number,
	id: string,
): ViewMessage | undefined {
	return sideAt(ui, i).messages.find((m) => m.id === id);
}

/**
 * Which message a step acts on, so the other side picks the same one: nothing when it's
 * the newest one that has what the step needs (the runner's default), else its position.
 */
function refFor(
	ui: PageState,
	i: number,
	id: string,
	has: (m: ViewMessage) => boolean,
): { on?: MessageRef } {
	const list = visible(ui, i).reverse();
	if (list.find(has)?.id === id) return {};
	return { on: { last: list.findIndex((m) => m.id === id) + 1 } };
}

/**
 * "@member", "#general", "@Admin" and ":emoji:" as the flow's templates. Templates name
 * things, so every side's names count: a channel the bot made on one side only is one too.
 */
function toTemplates(text: string, sides: readonly SideState[]): string {
	const swaps: [string, string][] = sides.flatMap((s) => [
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
	]);
	swaps.sort((a, b) => b[0].length - a[0].length);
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
function stickToBottom(ui: PageState, box: HTMLElement): void {
	if (!ui.scrolledUp.has(box.id)) box.scrollTop = box.scrollHeight;
}

function draw(ui: PageState, sel: string, html: string): void {
	if (ui.drawn.get(sel) === html) return;
	ui.drawn.set(sel, html);
	$(sel).innerHTML = html;
}

function render(ui: PageState): void {
	if (!ui.state) return;
	settleJump(ui);
	const s0 = sideAt(ui, 0);
	const rows = allChannels(ui);
	if (!rows.some((c) => c.key === ui.channelKey && c.viewers.has(ui.me)))
		ui.channelKey =
			rows.find(
				(c) => c.type !== CHANNEL.CATEGORY && c.viewers.has(ui.me),
			)?.key ?? "";
	$("#status").textContent = ui.state.sides
		.map((s) => `${s.label}: ${s.status === "ready" ? s.ref : s.status}`)
		.join(" · ");
	draw(ui, "#guild-name", escapeHtml(s0.guild?.name ?? "…"));
	renderChannels(ui, rows);
	renderUsers(ui);
	const ch = rows.find((c) => c.key === ui.channelKey);
	draw(
		ui,
		"#channel-header",
		ch
			? `<span class="hash">#</span>${escapeHtml(ch.name)}<span class="viewing">viewing as <b>${escapeHtml(ui.me)}</b></span>`
			: "",
	);
	renderPanes(ui);
	renderFlow(ui);
	renderLog(ui);
	renderModalIfAny(ui);
	$("#composer-input").setAttribute(
		"placeholder",
		ch ? `Message #${ch.name}  (/ for commands)` : "",
	);
}

function renderChannels(ui: PageState, rows: ChannelRow[]): void {
	const sides = ui.state!.sides;
	const visibleChannels = rows.filter(
		(c) => c.type !== CHANNEL.CATEGORY && c.viewers.has(ui.me),
	);
	// a channel only some sides have (one side made it): which
	const only = (c: ChannelRow) =>
		c.sides.length < sides.length
			? `<span class="only">${escapeHtml(c.sides.map((i) => sides[i]!.label).join(", "))} only</span>`
			: "";
	const item = (c: ChannelRow) =>
		`<div class="channel${c.key === ui.channelKey ? " active" : ""}" data-act="channel" data-key="${escapeHtml(c.key)}" data-name="${escapeHtml(c.name)}"><span class="hash">#</span>${escapeHtml(c.name)}${only(c)}</div>`;
	const categories = rows.filter((c) => c.type === CHANNEL.CATEGORY);
	draw(
		ui,
		"#channels",
		visibleChannels
			.filter((c) => !c.category)
			.map(item)
			.join("") +
			categories
				.map((cat) => {
					const inside = visibleChannels.filter(
						(c) => c.category === cat.name,
					);
					// an empty category still shows, as on Discord, to whoever can see it
					if (!inside.length && !cat.viewers.has(ui.me)) return "";
					return `<div class="category" data-key="${escapeHtml(cat.key)}" data-name="${escapeHtml(cat.name)}">${escapeHtml(cat.name)}${only(cat)}</div>${inside.map(item).join("")}`;
				})
				.join(""),
	);
}

function renderUsers(ui: PageState): void {
	// every side's members (one may have joined on one side only)
	const seen = new Map<string, SideState["members"][number]>();
	for (const s of ui.state!.sides)
		for (const m of s.members) {
			const had = seen.get(m.name);
			if (!had || (had.left && !m.left)) seen.set(m.name, m);
		}
	draw(
		ui,
		"#users",
		[...seen.values()]
			.map(
				(m) =>
					`<button class="user${m.name === ui.me ? " active" : ""}${m.left ? " left" : ""}" data-act="user" data-name="${escapeHtml(m.name)}"><span class="avatar small" style="background:${avatarColor(m.name)}">${escapeHtml(m.name.slice(0, 1).toUpperCase())}</span><span class="user-name">${escapeHtml(m.name)}</span><span class="user-roles">${escapeHtml(
						m.left
							? "left the server"
							: [m.owner ? "owner" : "", ...m.roles]
									.filter((x) => x)
									.join(", ") || "no roles",
					)}</span></button>`,
			)
			.join(""),
	);
}

/** A pane's messages, or why it has none. */
function paneHtml(
	ui: PageState,
	s: SideState,
	row: ChannelRow | undefined,
	msgs: Parameters<typeof renderMessages>[0],
): string {
	if (!channelOf(ui, s) && row)
		return `<div class="empty">There's no #${escapeHtml(row.name)} on this side.</div>`;
	if (!msgs.length)
		return `<div class="empty">No messages in this channel yet.</div>`;
	return renderMessages(msgs, ctxFor(ui, s), ui.hidden);
}

function renderPanes(ui: PageState): void {
	const sides = ui.state!.sides;
	const panes = $("#panes");
	panes.classList.toggle("compare", sides.length > 1);
	if (panes.children.length !== sides.length) {
		ui.drawn.forEach((_, k) => k.startsWith("#pane") && ui.drawn.delete(k));
		panes.innerHTML = sides
			.map(
				(_, i) =>
					`<section class="pane" data-side="${i}"><div class="pane-head" id="pane-head-${i}"></div><div class="pane-caption" id="pane-caption-${i}"></div><div class="messages" id="pane-${i}"></div><div class="pane-composer" id="pane-composer-${i}"><div class="fake-input" id="pane-fake-${i}" data-act="dock" data-side="${i}"></div></div><div class="pane-modal" id="pane-modal-${i}" hidden></div><div class="pane-fx" id="pane-fx-${i}" hidden></div></section>`,
			)
			.join("");
		dock(
			ui,
			ui.docked < 0 || ui.docked >= sides.length
				? sides.length - 1
				: ui.docked,
		);
	}
	const row = allChannels(ui).find((c) => c.key === ui.channelKey);
	for (const box of document.querySelectorAll<HTMLElement>(".fake-input"))
		box.dataset.placeholder = row ? `Message #${row.name}` : "";
	sides.forEach((s, i) => {
		draw(ui, `#pane-head-${i}`, paneHeadHtml(s, sides.length));
		draw(ui, `#pane-caption-${i}`, captionHtml(ui, i, s));
		const msgs = visible(ui, i);
		const before = ui.drawn.get(`#pane-${i}`);
		draw(ui, `#pane-${i}`, paneHtml(ui, s, row, msgs));
		if (before !== ui.drawn.get(`#pane-${i}`))
			stickToBottom(ui, $(`#pane-${i}`));
		renderDraft(ui, i, s);
	});
}

const CAPTION_ICON = {
	playing: "▶",
	running: "⏳",
	done: "✓",
	failed: "✗",
	stopped: "■",
};

/** The line over a pane: the step it plays (or played) and whether it's done. */
function captionHtml(ui: PageState, i: number, s: SideState): string {
	const gaveUp =
		s.gaveUp !== undefined
			? `<div class="gave-up">This way can't do it: ${escapeHtml(s.gaveUp)}</div>`
			: "";
	const c = ui.captions.get(i);
	if (!c)
		return ui.state!.flow.rows.length
			? `<div class="caption past"><span class="cap-icon">·</span><span class="cap-text"><span class="cap-main">${ui.captions.size ? "waits" : "Next step plays the first step"}</span></span><span class="cap-hint"></span></div>${gaveUp}`
			: gaveUp;
	const hint = captionHint(c, ui.playing, !!ui.state!.flow.next);
	// the caption keeps its size whatever it says (the step list has the whole text), so
	// the chat under it doesn't move; the hint keeps its place even when empty
	const full = c.note ? `${c.text}\n${c.note}` : c.text;
	return `<div class="caption ${c.status}${c.past ? " past" : ""}" title="${escapeHtml(full)}"><span class="cap-icon">${CAPTION_ICON[c.status]}</span><span class="cap-text"><span class="cap-main">${escapeHtml(c.text)}</span>${c.note ? `<small>${escapeHtml(c.note)}</small>` : ""}</span><span class="cap-hint">${hint}</span></div>${gaveUp}`;
}

/** What a draft step typed in the side's chat box, shown there until it's sent. */
function renderDraft(ui: PageState, i: number, s: SideState): void {
	const box = document.getElementById(`pane-fake-${i}`);
	const slot = document.getElementById(`pane-composer-${i}`);
	if (!box || !slot) return;
	// the animation types in the box itself
	if (ui.anim && box.classList.contains("typing")) return;
	const d = Object.hasOwn(s.drafts, ui.me)
		? // eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
			s.drafts[ui.me]!
		: undefined;
	// a draft is a send or slash step
	const step = d?.chat as StepOf<"send"> | StepOf<"slash"> | undefined;
	const here =
		d?.in !== undefined && channelNamed(ui, d.in)?.key === ui.channelKey;
	const key = JSON.stringify([i, ui.me, d?.chat]);
	const show = step && here && ui.adopted !== key;
	slot.classList.toggle("has-draft", !!show);
	if (!show) {
		if (!box.classList.contains("sending")) box.textContent = "";
		return;
	}
	box.dataset.draft = key;
	const html =
		"send" in step
			? escapeHtml(typed(String(step.send), s.names))
			: slashHtml(
					`/${String(step.slash)}`,
					slashOptions(step, s.names, (name, option) =>
						optionPrefix(ui, name, option, i),
					),
				);
	if (box.innerHTML !== html) box.innerHTML = html;
}

/** Puts the chat box you type in into pane `i`. */
function dock(ui: PageState, i: number): void {
	ui.docked = i;
	const slot = document.getElementById(`pane-composer-${i}`);
	if (!slot) return;
	for (const s of document.querySelectorAll(".pane-composer"))
		s.classList.toggle("docked", s === slot);
	slot.append($("#composer-area"));
}

/** Resolves once `cond` holds for the state (checked on each state the server sends). */
function until(ui: PageState, cond: () => boolean): Promise<void> {
	if (cond()) return Promise.resolve();
	return new Promise((resolve) =>
		ui.waiters.push(() => {
			if (!cond()) return false;
			resolve();
			return true;
		}),
	);
}

/** Side `side`'s slash commands as Discord's command list shows them: "ticket", "command add", … */
function commandList(
	ui: PageState,
	side: number,
): { name: string; description: string }[] {
	const out: { name: string; description: string }[] = [];
	const walk = (path: string, defs: OptionDef[], description: string) => {
		const subs = defs.filter(
			(o) =>
				o.type === OPTION.SUB_COMMAND ||
				o.type === OPTION.SUB_COMMAND_GROUP,
		);
		if (!subs.length) out.push({ name: path, description });
		for (const o of subs)
			walk(`${path} ${o.name}`, o.options ?? [], o.description ?? "");
	};
	for (const c of slashCommands(ui, side))
		walk(c.name, c.options ?? [], c.description ?? "");
	return out;
}

/** Steps whose user and channel don't matter to what shows (nothing to switch to). */
const NO_PLACE = new Set<StepKind>([
	"pause",
	"join",
	"leave",
	"giveUp",
	"nothing",
]);

/**
 * Before a move's own animation: if its user isn't the one the page acts as, the cursor
 * clicks them in Act as; if its channel isn't the one shown, the cursor clicks it.
 */
async function goToPlace(
	ui: PageState,
	step: Step,
	side: SideState,
	signal: AbortSignal,
): Promise<void> {
	const kind = stepKind(step);
	if (NO_PLACE.has(kind)) return;
	const as = step.as ?? side.current?.as;
	if (as && as !== ui.me && ui.state!.users.includes(as)) {
		const el = document.querySelector(
			`#users .user[data-name="${CSS.escape(as)}"]`,
		);
		if (el) await clickAt(el, signal);
		ui.me = as;
		ui.modalShown.clear();
		render(ui);
	}
	// settings steps happen outside a channel
	if (kind === "createChannel" || kind === "editPermissions") return;
	const where = step.in ?? side.current?.in;
	const row = where ? channelNamed(ui, where) : undefined;
	if (row && row.key !== ui.channelKey) {
		const el = document.querySelector(
			`#channels .channel[data-key="${CSS.escape(row.key)}"]`,
		);
		if (el) await clickAt(el, signal);
		ui.channelKey = row.key;
		ui.scrolledUp.clear();
		render(ui);
	}
}

/**
 * Next step: one side's steps in the next row (a row pairs the left side's steps with the
 * right side's equivalent), each animated, then run. During an animation it finishes the
 * animation at once instead (the step then runs). Acting by hand during the animation
 * takes over: the step doesn't run.
 */
async function nextMove(ui: PageState): Promise<void> {
	if (ui.anim) {
		ui.anim.abort("skip");
		return;
	}
	const f = ui.state?.flow;
	if (!f?.next || f.running || f.seeking !== undefined || ui.phase !== "idle")
		return;
	if (ui.state!.recorded.length) return;
	ui.justDone = false;
	// one action per press: a row's side with several plays them over several presses
	if ((await playMove(ui, f.next)) === "stopped") {
		render(ui);
		return;
	}
	ui.justDone = true;
	render(ui);
}

/** One step of a row's side: animated, then run. */
async function playMove(
	ui: PageState,
	move: Move,
): Promise<"ok" | "failed" | "stopped"> {
	const f = ui.state!.flow;
	const found = moveStep(ui, move);
	const text = moveText(
		found && { ...found, nothing: "nothing" in found.step },
		move.index,
	);
	const side = sideAt(ui, move.side);
	const ctrl = new AbortController();
	ui.anim = ctrl;
	ui.phase = "animating";
	cleanUp();
	clearMarks();
	for (const [k, c] of ui.captions) ui.captions.set(k, { ...c, past: true });
	ui.captions.set(move.side, {
		text,
		status: "playing",
		...(found?.note ? { note: found.note } : {}),
	});
	document.body.classList.add("animating");
	render(ui);
	try {
		if (found) {
			await goToPlace(ui, found.step, side, ctrl.signal);
			await animate(found.step, {
				side: move.side,
				messages: visible(ui, move.side),
				names: side.names,
				signal: ctrl.signal,
				optionPrefix: (name, option) =>
					optionPrefix(ui, name, option, move.side),
				commands: commandList(ui, move.side),
				ui: {
					selectMenu: selectPopover.bind(null, ui),
					reactionPicker: (el) => reactionPopover(ui, el),
					messageMenu: messageMenu.bind(null, ui),
					close: closePopover,
				},
				channelEl: (name) => {
					const row = channelNamed(ui, name, true);
					return row
						? document.querySelector<HTMLElement>(
								`#channels [data-key="${CSS.escape(row.key)}"]`,
							)
						: null;
				},
			});
		}
	} finally {
		ui.anim = undefined;
	}
	if (ctrl.signal.reason === "takeover") {
		// the user acts by hand instead: the move doesn't run
		cleanUp();
		document.body.classList.remove("animating");
		ui.phase = "idle";
		ui.captions.set(move.side, {
			text,
			status: "stopped",
			note: "You took over: this step didn't run.",
		});
		render(ui);
		return "stopped";
	}
	ui.phase = "running";
	ui.captions.set(move.side, {
		...ui.captions.get(move.side)!,
		status: "running",
	});
	render(ui);
	const stopFx = found ? whileRunning(found.step, move.side) : () => {};
	const ran = f.ran;
	send({ type: "next" });
	await until(ui, () => ui.state!.flow.ran > ran && !ui.state!.flow.running);
	stopFx();
	document.body.classList.remove("animating");
	cleanUp();
	ui.phase = "idle";
	const r = sideAt(ui, move.side).results[move.row];
	const ok = !r || r.ok;
	if (found) afterRun(found.step, move.side, ok);
	ui.captions.set(move.side, {
		text,
		status: ok ? "done" : "failed",
		...resultNote(ok, found?.note, r?.error),
	});
	ui.adopted = "";
	ui.drawn.clear();
	render(ui);
	return ok ? "ok" : "failed";
}

/** The user acts on the page during an animation or Play: the flow stops for them. */
function takeOver(ui: PageState): void {
	if (!ui.anim && !ui.playing) return;
	ui.playing = false;
	ui.anim?.abort("takeover");
	render(ui);
}

async function play(ui: PageState): Promise<void> {
	if (ui.playing) return;
	ui.playing = true;
	render(ui);
	while (ui.playing && ui.state?.flow.next && !ui.state.recorded.length) {
		await nextMove(ui);
		const f = ui.state.flow;
		if (f.next && sideAt(ui, f.next.side).results.some((r) => r && !r.ok))
			break;
		if (ui.playing) await new Promise((r) => setTimeout(r, 900));
	}
	ui.playing = false;
	render(ui);
}

/** Go to the start of a row of the step list (its first move), without the animations. */
function seekTo(ui: PageState, row: number): void {
	if (ui.phase !== "idle") return;
	const f = ui.state!.flow;
	// the moves before the row: one per side that has a step in each earlier row
	let to = 0;
	for (let r = 0; r < row; r++)
		ui.state!.sides.forEach((_, side) => {
			to += rowSteps(ui, r, side).length;
		});
	if (to === f.ran && !ui.state!.recorded.length) return;
	jumpTo(ui, to);
}

/** Rebuild the world and play `to` moves without their animations. */
function jumpTo(ui: PageState, to: number): void {
	ui.playing = false;
	ui.captions.clear();
	cleanUp();
	clearMarks();
	ui.jump = { to, started: false };
	ui.state!.sides.forEach((_, i) =>
		ui.captions.set(i, {
			text: "Skipping ahead",
			note: "The steps before it run without their animations.",
			status: "running",
		}),
	);
	send({ type: "seek", to });
}

/** The one line under the flow's buttons: always there, so the step list doesn't jump. */
function flowHint(
	ui: PageState,
	seeking: boolean,
	handled: boolean,
	busy: boolean,
	done: boolean,
): string {
	const f = ui.state!.flow;
	if (seeking)
		return `<p class="hint">Going to step ${f.seeking! + 1} of ${f.moves}…</p>`;
	if (handled)
		return `<p class="hint took-over">You took over after ${f.ran} of ${f.moves} steps. <button data-act="resume">Back to the flow here</button> rebuilds the world and plays it up to there.</p>`;
	if (busy)
		return '<p class="hint">Click anything on the page to take over.</p>';
	if (done)
		return '<p class="hint">That\'s the end. Click a step to go back to it.</p>';
	return '<p class="hint">Click a step to go there. Click anything on the page to take over.</p>';
}

/** Once a jump ends, the captions say where it landed (and Next lights up). */
function settleJump(ui: PageState): void {
	const f = ui.state!.flow;
	if (!ui.jump) return;
	if (f.seeking !== undefined) {
		ui.jump.started = true;
		return;
	}
	if (!ui.jump.started && f.ran !== ui.jump.to) return;
	const landed = f.ran === ui.jump.to;
	ui.state!.sides.forEach((_, i) =>
		ui.captions.set(i, {
			text: landed ? "Jumped here" : `Stopped at step ${f.ran + 1}`,
			note: landed
				? "The steps before it ran without their animations."
				: "A step before it failed.",
			status: landed ? "done" : "failed",
			// the "Next step" hint goes on the side that plays next
			past: i !== f.next?.side,
		}),
	);
	ui.jump = undefined;
	ui.justDone = landed;
}

const ICON = {
	ok: "✓",
	fail: "✗",
	slow: "⌛",
	todo: "·",
} as const;

/** How a step's result shows in the step list. */
function resultKind(r: StepOutcome | null | undefined): keyof typeof ICON {
	if (!r) return "todo";
	if (!r.ok) return "fail";
	return r.timedOut ? "slow" : "ok";
}

function renderFlow(ui: PageState): void {
	const st = ui.state!;
	const f = st.flow;
	const done = !f.next;
	// a step done by hand puts the world somewhere the flow didn't plan for: only Restart
	const handled = st.recorded.length > 0;
	const stuck = done || handled;
	const at = f.next?.row ?? f.rows.length;
	// a line marks where the flow is: the steps above it ran, the one below it runs next
	const divider = `<li class="divider" aria-label="next step"><span>${done ? "end" : "next"}</span></li>`;
	draw(
		ui,
		"#flow-head",
		`<select id="flow-select"><option value=""${f.file ? "" : " selected"}>Playground (no steps)</option>${st.flows
			.map(
				(x) =>
					`<option value="${escapeHtml(x.file)}"${x.file === f.file ? " selected" : ""}>${escapeHtml(x.name)}</option>`,
			)
			.join("")}</select>
		${f.description ? `<p class="flow-description">${escapeHtml(f.description)}</p>` : ""}
		${f.rows.length ? "" : '<p class="hint">No scripted steps: use the server as any of the users.</p>'}`,
	);
	draw(ui, "#flow-steps", flowStepsHtml(ui, at, divider));
	const seeking = f.seeking !== undefined;
	const busy = ui.phase !== "idle" || seeking || f.running;
	const nextLabel = nextStepLabel(ui.phase, f.running);
	draw(
		ui,
		"#flow-buttons",
		`<button data-act="reset" title="A new world, back at the first step">⟲ Restart</button>
		<button data-act="next" class="${ui.justDone && !stuck && !ui.playing ? "ready" : ""}${ui.phase === "animating" ? " skip" : ""}" title="Plays the next step (→ or Space); during its animation, finishes it"${(stuck && ui.phase === "idle") || seeking || ui.phase === "running" ? " disabled" : ""}>${nextLabel}</button>
		${ui.playing ? '<button data-act="pause">Pause</button>' : `<button data-act="play"${stuck || busy ? " disabled" : ""}>Play</button>`}
		${flowHint(ui, seeking, handled, busy, done)}`,
	);
	draw(ui, "#flow-extra", flowExtraHtml(ui));
	keepDividerInView();
}

/** The step list: each row, with the line where the flow is (`at`). */

/**
 * The side that plays a user story's role: "after" on the last side, "before" on the first
 * when there are two; with one side nobody plays "before" (-1).
 */
function storySide(role: "before" | "after", sides: number): number {
	if (role === "after") return sides - 1;
	return sides === 2 ? 0 : -1;
}

function flowStepsHtml(ui: PageState, at: number, divider: string): string {
	const st = ui.state!;
	const f = st.flow;
	const done = !f.next;
	const sideIcons = (i: number, only?: number) =>
		st.sides
			.map((s, j) => ({ s, j }))
			.filter(({ j }) => only === undefined || j === only)
			.map(({ s, j }) => {
				const next = f.next?.row === i && f.next.side === j;
				// a side partway through its steps isn't done yet
				const r = next ? null : s.results[i];
				const k = resultKind(r);
				const title = r
					? `${s.label}: ${r.ok ? "ok" : r.error} (${r.ms} ms, ${r.calls} REST calls)`
					: s.label;
				return `<span class="st ${k}${next ? " next" : ""}" title="${escapeHtml(title)}">${ICON[k]}</span>`;
			})
			.join("");
	return f.rows.length
		? f.rows
				.map((s, i) => {
					const text = (t: { text: string; note?: string }) =>
						`${escapeHtml(t.text)}${t.note ? `<small>${escapeHtml(t.note)}</small>` : ""}`;
					const row = (body: string, cls = "") =>
						`${i === at ? divider : ""}<li class="${i < at ? "ran" : ""}${cls}" data-act="seek" data-row="${i}" title="Go here: the steps before it run, without the animations">${body}</li>`;
					if (s.shared)
						return row(
							`<span class="icons">${sideIcons(i)}</span><span>${text(s.after[0]!)}</span>`,
							s.after[0]!.kind === "expect" ? " check" : "",
						);
					// a user story's pair: the left side plays "before" (with two sides), then
					// the right side its equivalent, "after"
					const path = (role: "before" | "after") => {
						const steps = s[role];
						const side = storySide(role, st.sides.length);
						// a side with several steps plays one per press: which ran, which is next
						const here = f.next?.row === i && f.next.side === side;
						const sub = (k: number) => {
							if (!here) return "";
							if (k === f.next!.index) return ' class="sub-next"';
							return k < f.next!.index ? ' class="sub-ran"' : "";
						};
						const lines =
							steps.length > 1
								? `<ol class="path-steps">${steps.map((p, k) => `<li${sub(k)}>${text(p)}</li>`).join("")}</ol>`
								: text(steps[0]!);
						return `<div class="path ${role}"><span class="icons">${side < 0 ? '<span class="st todo">–</span>' : sideIcons(i, side)}</span><span><b>${role}</b> ${lines}</span></div>`;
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
		: "";
}

/** The latency, both-sides switch and recording under the step list. */
function flowExtraHtml(ui: PageState): string {
	const st = ui.state!;
	return `<h3>Latency</h3>
		<div class="latency"><label>REST <input id="rest-ms" type="number" min="0" value="${st.latency.restMs}"> ms</label><label>gateway <input id="gateway-ms" type="number" min="0" value="${st.latency.gatewayMs}"> ms</label><button data-act="latency">Set</button></div>
		${st.sides.length > 1 ? `<label class="mirror"><input type="checkbox" id="mirror"${ui.mirror ? " checked" : ""}> actions go to both sides</label>` : ""}
		<h3>Recorded</h3>
		<p class="hint">${st.recorded.length} step${st.recorded.length === 1 ? "" : "s"} since the world was built.</p>
		<div class="buttons"><button data-act="copy-flow"${st.recorded.length ? "" : " disabled"}>Copy as a flow</button><button data-act="download-flow"${st.recorded.length ? "" : " disabled"}>Download</button></div>`;
}

/** Keeps the line in view inside the step list (only the list scrolls, not the panel). */
function keepDividerInView(): void {
	const list = $("#flow-steps");
	const line = list.querySelector<HTMLElement>("li.divider");
	if (line) {
		const top =
			line.getBoundingClientRect().top -
			list.getBoundingClientRect().top +
			list.scrollTop;
		if (
			top < list.scrollTop ||
			top > list.scrollTop + list.clientHeight - 40
		)
			list.scrollTop = Math.max(0, top - list.clientHeight / 3);
	}
}

function renderLog(ui: PageState): void {
	const st = ui.state!;
	const s = st.sides[ui.logSide] ?? st.sides[0]!;
	const tabs =
		st.sides.length > 1
			? st.sides
					.map(
						(x, i) =>
							`<button class="${i === ui.logSide ? "active" : ""}" data-act="log-side" data-side="${i}">${escapeHtml(x.label)}</button>`,
					)
					.join("")
			: "";
	const filters = ["step", "error", "rest", "gateway", "bot"]
		.map(
			(k) =>
				`<label><input type="checkbox" data-act="log-kind" value="${k}"${logKinds.has(k) ? " checked" : ""}>${k}</label>`,
		)
		.join("");
	draw(ui, "#log-head", `${tabs}<span class="filters">${filters}</span>`);
	draw(
		ui,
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
	stickToBottom(ui, $("#log-list"));
}

function entities(s: SideState) {
	return {
		users: s.members.map((m) => m.name),
		roles: s.roles.filter((r) => r.name !== "@everyone").map((r) => r.name),
		channels: s.channels
			.filter((c) => c.type !== CHANNEL.CATEGORY)
			.map((c) => c.name),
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
function renderModalIfAny(ui: PageState): void {
	ui.state!.sides.forEach((s, i) => {
		const overlay = document.getElementById(`pane-modal-${i}`);
		if (!overlay) return;
		if (!Object.hasOwn(s.modals, ui.me)) {
			overlay.hidden = true;
			overlay.innerHTML = "";
			ui.modalShown.delete(i);
			return;
		}
		// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
		const modal = s.modals[ui.me]!;
		const key = `${ui.me}:${modal.custom_id}`;
		if (ui.modalShown.get(i) === key) return;
		ui.modalShown.set(i, key);
		overlay.innerHTML = renderModal(modal, entities(s), ctxFor(ui, s));
		overlay
			.querySelector(".modal-close")
			?.insertAdjacentHTML(
				"beforebegin",
				'<span class="modal-tools"><button type="button" data-act="modal-json" data-op="copy">Copy JSON</button><button type="button" data-act="modal-json" data-op="edit">Open in editor</button></span>',
			);
		overlay.hidden = false;
		ui.formDraftShown.delete(i);
		if (!ui.anim)
			overlay
				.querySelector<HTMLElement>("input,textarea,select")
				?.focus();
	});
	applyFormDrafts(ui);
}

/** What a draft step filled in a form, put in the form on the page. */
function applyFormDrafts(ui: PageState): void {
	ui.state!.sides.forEach((s, i) => {
		const form = document.querySelector<HTMLElement>(
			`#pane-modal-${i} form.modal`,
		);
		const d = Object.hasOwn(s.drafts, ui.me)
			? // eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
				s.drafts[ui.me]!.form
			: undefined;
		if (!form || !d) return;
		const json = JSON.stringify([ui.modalShown.get(i), d]);
		if (ui.formDraftShown.get(i) === json) return;
		ui.formDraftShown.set(i, json);
		for (const [k, v] of Object.entries(d))
			setField(form, k, typeof v === "string" ? typed(v, s.names) : v);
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
	$("#popover").classList.remove("bare");
}

function openPopover(anchor: HTMLElement, html: string): HTMLElement {
	const p = $("#popover");
	p.classList.remove("bare");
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

/** The choices a select menu offers: its own options, or this side's users, roles or channels. */
function selectChoices(
	sel: Component,
	e: ReturnType<typeof entities>,
): { label: string; description?: string }[] {
	const labels = (names: string[]) => names.map((label) => ({ label }));
	switch (sel.type) {
		case COMPONENT.STRING_SELECT:
			return (sel.options ?? []).map((o) => ({
				label: o.label,
				...(o.description ? { description: o.description } : {}),
			}));
		case COMPONENT.USER_SELECT:
			return labels(e.users);
		case COMPONENT.ROLE_SELECT:
			return labels(e.roles);
		case COMPONENT.CHANNEL_SELECT:
			return labels(e.channels);
		default:
			// a mentionable select
			return labels([...e.users, ...e.roles]);
	}
}

function selectPopover(ui: PageState, el: HTMLElement): HTMLElement | null {
	const i = sideOf(el);
	const m = message(ui, i, el.dataset.msg!);
	const sel = m
		? allComponents(m.components).find(
				(c) => c.custom_id === el.dataset.customId,
			)
		: undefined;
	if (!m || !sel) return null;
	const s = sideAt(ui, i);
	const e = entities(s);
	// what the select has chosen now shows ticked
	const chosen = new Set([
		...(sel.options ?? []).filter((o) => o.default).map((o) => o.label),
		...(sel.default_values ?? []).map((v) => e.names[v.id] ?? v.id),
	]);
	const choices = selectChoices(sel, e);
	const many = (sel.max_values ?? 1) > 1;
	const p = openPopover(
		el,
		`<div class="popover-title">${escapeHtml(sel.placeholder ?? "Choose")}${many ? ` <small>(${sel.min_values ?? 1}–${sel.max_values})</small>` : ""}</div>${choices
			.map(
				(c) =>
					`<label class="option">${many ? `<input type="checkbox" value="${escapeHtml(c.label)}"${chosen.has(c.label) ? " checked" : ""}>` : ""}<span data-act="${many ? "" : "choose"}" data-value="${escapeHtml(c.label)}">${escapeHtml(c.label)}${c.description ? `<small>${escapeHtml(c.description)}</small>` : ""}</span></label>`,
			)
			.join(
				"",
			)}${many ? '<button class="btn btn-primary" data-act="choose-many">Choose</button>' : ""}`,
	);
	const done = (values: string[]) => {
		closePopover();
		act(
			ui,
			{
				select: values,
				...(sel.placeholder ? { placeholder: sel.placeholder } : {}),
				...refFor(ui, i, m.id, (v) =>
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
	return p;
}

function reactionPopover(
	ui: PageState,
	el: HTMLElement,
	id = el.dataset.msg!,
): HTMLElement {
	const i = sideOf(el);
	const custom = sideAt(ui, i).emojis.map((e) => `:${e.name}:`);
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
		react(ui, i, id, b.dataset.emoji!);
	};
	return p;
}

function react(ui: PageState, i: number, id: string, emoji: string): void {
	const k = visible(ui, i)
		.reverse()
		.findIndex((m) => m.id === id);
	act(ui, { react: emoji, on: { last: k + 1 } }, i);
}

/**
 * A message's context menu (right-click, or More in its hover bar): Add Reaction, Apps with
 * the bot's message commands, and the message's JSON. Ephemeral messages have neither
 * reactions nor Apps, as on Discord.
 */
function messageMenu(
	ui: PageState,
	el: HTMLElement,
	x: number,
	y: number,
): HTMLElement | null {
	const i = sideOf(el);
	const id = el.dataset.id ?? el.dataset.msg!;
	const msg = message(ui, i, id);
	if (!msg) return null;
	const cmds = sideAt(ui, i).commands.filter(
		(c) => c.type === COMMAND.MESSAGE,
	);
	const p = $("#popover");
	p.classList.add("bare");
	p.innerHTML = `<div class="context-menu">${
		msg.ephemeralFor
			? ""
			: `<div class="menu-item" data-menu="react">Add Reaction<span class="chev">›</span></div><div class="menu-item sub" data-sub="apps">Apps<span class="chev">›</span><div class="context-menu submenu">${
					cmds.length
						? cmds
								.map(
									(c) =>
										`<div class="menu-item" data-cmd="${escapeHtml(c.name)}">${APPS_GLYPH}${escapeHtml(c.name)}</div>`,
								)
								.join("")
						: '<div class="menu-item disabled">No apps</div>'
				}</div></div><div class="menu-sep"></div>`
	}<div class="menu-item" data-json="copy">Copy JSON</div><div class="menu-item" data-json="edit">Open in editor</div></div>`;
	p.hidden = false;
	p.style.left = `${Math.max(8, Math.min(x, innerWidth - p.offsetWidth - 8))}px`;
	p.style.top = `${Math.max(8, Math.min(y, innerHeight - p.offsetHeight - 8))}px`;
	p.onclick = (ev) => {
		const t = ev.target as HTMLElement;
		const j = t.closest<HTMLElement>("[data-json]");
		if (j) {
			closePopover();
			share(ui, i, messagePayload(msg), j.dataset.json!);
			return;
		}
		if (t.closest("[data-menu=react]")) {
			closePopover();
			reactionPopover(ui, el, id);
			return;
		}
		const b = t.closest<HTMLElement>("[data-cmd]");
		if (!b) return;
		closePopover();
		const k = visible(ui, i)
			.reverse()
			.findIndex((m) => m.id === id);
		act(ui, { menu: b.dataset.cmd!, on: { last: k + 1 } }, i);
	};
	return p.querySelector<HTMLElement>(".context-menu");
}

const APPS_GLYPH = '<span class="apps-glyph">⌘</span>';

// ---------------------------------------------------------------- the editor

/** A message as the JSON a bot sends (what the editor, demo/ui/editor/page.ts, takes). */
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
function jsonPopover(ui: PageState, el: HTMLElement): void {
	const i = sideOf(el);
	const m = message(ui, i, el.dataset.msg!);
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
		share(ui, i, messagePayload(m), b.dataset.json!);
	};
}

/** Copies a message or modal's JSON ("copy"), or opens it in the editor ("edit"). */
function share(ui: PageState, i: number, doc: object, how: string): void {
	const json = JSON.stringify(doc, null, 2);
	if (how === "edit") {
		window.open(
			editorLink({ doc, names: namesIn(json, sideAt(ui, i).names) }),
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

/** "#" for side `side`'s slash command's channel option, "@" for a user, role or mentionable one. */
function optionPrefix(
	ui: PageState,
	slashName: string,
	option: string,
	side: number,
): string {
	const [name, ...path] = slashName.split(" ");
	const cmd = slashCommands(ui, side).find((c) => c.name === name);
	if (!cmd) return "";
	try {
		const t = optionsAt(cmd, path).find((o) => o.name === option)?.type;
		return mentionSigil(t);
	} catch {
		return "";
	}
}

/** The side the chat box is in: the slash commands it offers are that side's bot's. */
function composerSide(ui: PageState): number {
	return Math.max(ui.docked, 0);
}

/** Side `side`'s bot's slash commands (the chat box's side by default). */
function slashCommands(ui: PageState, side = composerSide(ui)) {
	return sideAt(ui, side).commands.filter(
		(c) => (c.type ?? COMMAND.SLASH) === COMMAND.SLASH,
	);
}

function renderSuggestions(ui: PageState): void {
	const text = $<HTMLInputElement>("#composer-input").value;
	const box = $("#suggestions");
	if (!text.startsWith("/") || ui.slash) {
		box.hidden = true;
		return;
	}
	const word = text.slice(1).split(/\s/)[0]!.toLowerCase();
	const list = slashCommands(ui)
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

function optionInput(
	ui: PageState,
	o: OptionDef,
	value: string,
	s: SideState,
): string {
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

function renderSlashForm(ui: PageState): void {
	const box = $("#slash-form");
	if (!ui.slash) {
		box.hidden = true;
		box.innerHTML = "";
		return;
	}
	const cmd = slashCommands(ui).find((c) => c.name === ui.slash!.name);
	if (!cmd) return;
	const s = sideAt(ui, composerSide(ui));
	let defs: OptionDef[];
	try {
		defs = optionsAt(cmd, ui.slash.path);
	} catch {
		ui.slash.path = [];
		defs = cmd.options ?? [];
	}
	const subs = defs.filter(
		(o) =>
			o.type === OPTION.SUB_COMMAND ||
			o.type === OPTION.SUB_COMMAND_GROUP,
	);
	const head = `<div class="slash-title">/${escapeHtml([cmd.name, ...ui.slash.path].join(" "))}<span>${escapeHtml(cmd.description ?? "")}</span></div>`;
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
					`<label class="option-field"><span class="option-name">${escapeHtml(o.name)}${o.required ? '<span class="req">*</span>' : ""}</span><span class="option-description">${escapeHtml(o.description ?? "")}</span>${optionInput(ui, o, ui.slash!.values.get(o.name) ?? "", s)}</label>`,
			)
			.join(
				"",
			)}</div><div class="buttons"><button data-act="slash-cancel">Cancel</button><button class="btn-primary" data-act="slash-send">Send</button></div>`;
	}
	box.hidden = false;
	box.querySelector<HTMLElement>("input,select")?.focus();
}

function autocomplete(ui: PageState, input: HTMLInputElement): void {
	clearTimeout(ui.autocompleteTimer);
	ui.autocompleteTimer = setTimeout(() => {
		if (!ui.slash) return;
		const id = ui.nextId++;
		const values = Object.fromEntries([
			...ui.slash.values,
			[input.dataset.option!, input.value],
		]);
		ui.pendingAutocomplete.set(id, (choices) => {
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
			side: composerSide(ui),
			as: ui.me,
			in: ui.channelKey,
			command: ui.slash.name,
			path: ui.slash.path,
			options: values,
			focused: input.dataset.option!,
		});
	}, 250);
}

// ---------------------------------------------------------------- events

function readSlashValues(ui: PageState): void {
	if (!ui.slash) return;
	for (const el of document.querySelectorAll<
		HTMLInputElement | HTMLSelectElement
	>("#slash-form [data-option]"))
		ui.slash.values.set(el.dataset.option!, el.value);
}

function sendComposer(ui: PageState): void {
	const input = $<HTMLInputElement>("#composer-input");
	const text = input.value;
	if (!text.trim() || !ui.state) return;
	if (text.startsWith("/")) {
		const name = text.slice(1).split(/\s/)[0]!;
		if (slashCommands(ui).some((c) => c.name === name)) {
			ui.slash = { name, path: [], values: new Map() };
			input.value = "";
			renderSuggestions(ui);
			renderSlashForm(ui);
			return;
		}
	}
	act(ui, { send: toTemplates(text, ui.state.sides) });
	input.value = "";
	renderSuggestions(ui);
}

function submitModal(ui: PageState, form: HTMLFormElement): void {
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
	act(ui, { submit: answers }, sideOf(form));
}

function clickButton(ui: PageState, el: HTMLElement): void {
	const i = sideOf(el);
	const m = message(ui, i, el.dataset.msg!);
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
	act(ui, { click: unique ? text : index, ...refFor(ui, i, m.id, has) }, i);
}

/**
 * What each `data-act` does when clicked: `el` is the element that has it, `d` its
 * dataset, `ev` the click.
 */
const CLICKS: Record<
	string,
	(click: {
		ui: PageState;
		el: HTMLElement;
		d: DOMStringMap;
		ev: MouseEvent;
	}) => void
> = {
	channel: ({ ui, d }) => {
		ui.channelKey = d.key!;
		ui.scrolledUp.clear();
		render(ui);
	},
	user: ({ ui, d }) => {
		ui.me = d.name!;
		ui.modalShown.clear();
		render(ui);
	},
	click: ({ ui, el }) => {
		clickButton(ui, el);
	},
	"open-select": ({ ui, el }) => {
		selectPopover(ui, el);
	},
	react: ({ ui, el, d }) => {
		react(ui, sideOf(el), d.msg!, d.emoji!);
	},
	"add-reaction": ({ ui, el }) => {
		reactionPopover(ui, el);
	},
	more: ({ ui, el }) => {
		const msg = el.closest<HTMLElement>(".msg");
		const r = el.getBoundingClientRect();
		if (msg) messageMenu(ui, msg, r.left, r.bottom + 4);
	},
	"msg-json": ({ ui, el }) => {
		jsonPopover(ui, el);
	},
	hide: ({ ui, d, ev }) => {
		ev.preventDefault();
		ui.hidden.add(d.msg!);
		ui.drawn.clear();
		render(ui);
	},
	spoiler: ({ ui, el }) => {
		el.classList.add("revealed");
	},
	"modal-json": ({ ui, el, d }) => {
		const s = sideAt(ui, sideOf(el));
		if (Object.hasOwn(s.modals, ui.me))
			// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
			share(ui, sideOf(el), s.modals[ui.me]!, d.op!);
	},
	"close-modal": ({ ui }) => {
		hideModals();
		send({ type: "dismiss", as: ui.me });
	},
	reset: ({ ui }) => {
		ui.playing = false;
		ui.anim?.abort("takeover");
		ui.captions.clear();
		ui.justDone = false;
		cleanUp();
		clearMarks();
		send({ type: "reset" });
	},
	next: ({ ui }) => {
		void nextMove(ui);
	},
	seek: ({ ui, d, ev }) => {
		if ((ev.target as HTMLElement).closest("#flow-steps"))
			seekTo(ui, Number(d.row));
	},
	resume: ({ ui }) => {
		jumpTo(ui, ui.state!.flow.ran);
	},
	play: ({ ui }) => {
		void play(ui);
	},
	pause: ({ ui }) => {
		ui.playing = false;
		render(ui);
	},
	dock: ({ ui, d }) => {
		dock(ui, Number(d.side));
		adoptDraft(ui, Number(d.side));
		$<HTMLInputElement>("#composer-input").focus();
	},
	latency: ({ ui }) => {
		send({
			type: "latency",
			restMs: Number($<HTMLInputElement>("#rest-ms").value),
			gatewayMs: Number($<HTMLInputElement>("#gateway-ms").value),
		});
	},
	"copy-flow": ({ ui, el }) => {
		navigator.clipboard.writeText(recordedFlow(ui)).then(
			() => (el.textContent = "Copied"),
			() => (el.textContent = "Copy failed"),
		);
	},
	"download-flow": ({ ui }) => {
		const a = document.createElement("a");
		a.href = URL.createObjectURL(
			new Blob([recordedFlow(ui)], { type: "application/json" }),
		);
		a.download = "recorded.json";
		a.click();
		// not right away: a browser may still be starting the download after click()
		const href = a.href;
		setTimeout(() => URL.revokeObjectURL(href), 10_000);
	},
	"log-side": ({ ui, d }) => {
		ui.logSide = Number(d.side);
		render(ui);
	},
	"log-kind": ({ ui, el }) => {
		const input = el as HTMLInputElement;
		if (input.checked) logKinds.add(input.value);
		else logKinds.delete(input.value);
		render(ui);
	},
	"pick-command": ({ ui, d }) => {
		ui.slash = { name: d.name!, path: [], values: new Map() };
		$<HTMLInputElement>("#composer-input").value = "";
		renderSuggestions(ui);
		renderSlashForm(ui);
	},
	"pick-sub": ({ ui, d }) => {
		ui.slash!.path.push(d.name!);
		renderSlashForm(ui);
	},
	"slash-cancel": ({ ui }) => {
		ui.slash = undefined;
		renderSlashForm(ui);
	},
	"slash-send": ({ ui }) => {
		readSlashValues(ui);
		const s = ui.slash!;
		const options = Object.fromEntries(
			[...s.values]
				.filter(([, v]) => v !== "")
				.map(([k, v]) => [k, toTemplates(v, ui.state!.sides)]),
		);
		ui.slash = undefined;
		renderSlashForm(ui);
		act(ui, {
			slash: [s.name, ...s.path].join(" "),
			...(Object.keys(options).length ? { options } : {}),
		});
	},
	"ac-pick": ({ ui, el, d }) => {
		const input = document.querySelector<HTMLInputElement>(
			`#slash-form input[data-option="${CSS.escape(d.option!)}"]`,
		);
		if (input) input.value = d.value!;
		el.parentElement!.innerHTML = "";
	},
};

/** A draft in the side's chat box (a draft step typed it) goes into the composer to edit. */
function adoptDraft(ui: PageState, i: number): void {
	const box = document.getElementById(`pane-fake-${i}`);
	const s = sideAt(ui, i);
	if (!box?.dataset.draft || !Object.hasOwn(s.drafts, ui.me)) return;
	// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
	const step = s.drafts[ui.me]!.chat as
		StepOf<"send"> | StepOf<"slash"> | undefined;
	if (!step) return;
	ui.adopted = box.dataset.draft;
	if ("send" in step)
		$<HTMLInputElement>("#composer-input").value = typed(
			String(step.send),
			s.names,
		);
	else {
		const [name = "", ...path] = String(step.slash).split(/\s+/);
		ui.slash = {
			name,
			path,
			values: new Map(
				slashOptions(
					step as {
						slash: string;
						options?: Record<string, unknown>;
					},
					s.names,
					(command, option) => optionPrefix(ui, command, option, i),
				).map(([k, v]) => [k, v.replace(/^[#@]/, "")]),
			),
		};
		renderSlashForm(ui);
	}
	render(ui);
}

function recordedFlow(ui: PageState): string {
	return JSON.stringify(
		{
			name: "Recorded",
			description: `Recorded in the demo on ${new Date().toISOString().slice(0, 10)}.`,
			world: ui.state!.world,
			steps: ui.state!.recorded,
		},
		null,
		"\t",
	);
}

/** Runs the page on `ui`, its state. */
function startPage(ui: PageState): void {
	ws.addEventListener("message", (e) => {
		const m = JSON.parse(e.data as string) as ServerMessage;
		if (m.type === "state") {
			ui.state = m.state;
			if (!ui.state.users.includes(ui.me))
				ui.me = ui.state.users.includes("member")
					? "member"
					: ui.state.users[0]!;
			render(ui);
			for (let i = ui.waiters.length - 1; i >= 0; i--)
				if (ui.waiters[i]!()) ui.waiters.splice(i, 1);
		} else if (m.type === "autocomplete") {
			ui.pendingAutocomplete.get(m.id)?.(m.choices);
			ui.pendingAutocomplete.delete(m.id);
		}
	});

	// ---------------------------------------------------------------- drawing

	/** Scroll boxes the user hasn't scrolled up in stay at the bottom as content arrives. */
	document.addEventListener(
		"scroll",
		(ev) => {
			const box = ev.target as HTMLElement;
			if (!box.id) return;
			if (box.scrollHeight - box.scrollTop - box.clientHeight < 40)
				ui.scrolledUp.delete(box.id);
			else ui.scrolledUp.add(box.id);
		},
		true,
	);

	document.addEventListener("click", (ev) => {
		const t = ev.target as HTMLElement;
		if (!t.closest("#popover") && !t.closest("[data-act=open-select]"))
			closePopover();
		const el = t.closest<HTMLElement>("[data-act]");
		if (!el || !ui.state) return;
		const handler = Object.hasOwn(CLICKS, el.dataset.act!)
			? // eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn)
				CLICKS[el.dataset.act!]
			: undefined;
		handler?.({ ui, el, d: el.dataset, ev });
	});

	document.addEventListener("change", (ev) => {
		const t = ev.target as HTMLElement;
		if (t.id === "flow-select")
			send({ type: "flow", file: (t as HTMLSelectElement).value });
		if (t.id === "mirror") ui.mirror = (t as HTMLInputElement).checked;
	});

	document.addEventListener("input", (ev) => {
		const t = ev.target as HTMLInputElement;
		if (t.id === "composer-input") renderSuggestions(ui);
		if (t.dataset.autocomplete) autocomplete(ui, t);
	});

	document.addEventListener("submit", (ev) => {
		const form = ev.target as HTMLFormElement;
		ev.preventDefault();
		if (form.dataset.act === "submit-modal") submitModal(ui, form);
		if (form.id === "composer") sendComposer(ui);
	});

	// acting on the page during an animation or Play takes over from the flow
	document.addEventListener(
		"pointerdown",
		(ev) => {
			const t = ev.target as HTMLElement;
			if (ev.isTrusted && t.closest("#main, #sidebar, #popover"))
				takeOver(ui);
		},
		true,
	);

	// right-click on a message: its context menu
	document.addEventListener("contextmenu", (ev) => {
		const msg = (ev.target as HTMLElement).closest<HTMLElement>(".msg");
		if (!msg || !ui.state) return;
		ev.preventDefault();
		messageMenu(ui, msg, ev.clientX, ev.clientY);
	});

	document.addEventListener("keydown", (ev) => {
		const t = ev.target as HTMLElement;
		const typing = t.closest("input, textarea, select, [contenteditable]");
		// → or Space: Next step, as a video player's controls
		if (
			!typing &&
			!ev.ctrlKey &&
			!ev.metaKey &&
			!ev.altKey &&
			(ev.key === "ArrowRight" || ev.key === " ")
		) {
			ev.preventDefault();
			void nextMove(ui);
			return;
		}
		if (ev.key === "Escape") {
			closePopover();
			if (ui.slash) {
				ui.slash = undefined;
				renderSlashForm(ui);
			}
		}
	});
}

startPage(createPageState());
