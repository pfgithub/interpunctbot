// Drawing the page from the state: the channel and user lists, each side's pane (its caption,
// messages and chat box draft) and the log; the flow panel (flow-panel.ts) and the modals
// (modals.ts) are drawn from here too.

import { $ } from "../dom.ts";
import { CHANNEL, typed } from "../../../sim/flow/view.ts";
import type { StepOf } from "../../../sim/flow/format.ts";
import type { SideState } from "../../socket-messages.ts";
import { escapeHtml } from "../markdown.ts";
import { captionHint, paneHeadHtml } from "../captions.ts";
import { slashHtml, slashOptions } from "../playback.ts";
import { avatarColor, renderMessages } from "../render.ts";
import { type PageState, logKinds } from "./page-state.ts";
import { stickToBottom, draw } from "./draw.ts";
import {
	sideAt,
	channelOf,
	visible,
	type ChannelRow,
	allChannels,
	channelNamed,
	ctxFor,
	optionPrefix,
} from "./state.ts";
import { renderFlow } from "./flow-panel.ts";
import { settleJump } from "./jump.ts";
import { renderModalIfAny } from "./modals.ts";

export function render(ui: PageState): void {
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
			.map((m) => {
				const roles = m.left
					? "left the server"
					: [m.owner ? "owner" : "", ...m.roles]
							.filter((x) => x)
							.join(", ") || "no roles";
				const avatar = `<span class="avatar small" style="background:${avatarColor(m.name)}">${escapeHtml(m.name.slice(0, 1).toUpperCase())}</span>`;
				return (
					`<button class="user${m.name === ui.me ? " active" : ""}${m.left ? " left" : ""}" data-act="user" data-name="${escapeHtml(m.name)}">` +
					`${avatar}<span class="user-name">${escapeHtml(m.name)}</span><span class="user-roles">${escapeHtml(roles)}</span></button>`
				);
			})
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

/** Side `i`'s pane, empty: render() fills in its parts. */
function paneSkeleton(i: number): string {
	return [
		`<section class="pane" data-side="${i}">`,
		`<div class="pane-head" id="pane-head-${i}"></div>`,
		`<div class="pane-caption" id="pane-caption-${i}"></div>`,
		`<div class="messages" id="pane-${i}"></div>`,
		`<div class="pane-composer" id="pane-composer-${i}">`,
		`<div class="fake-input" id="pane-fake-${i}" data-act="dock" data-side="${i}"></div>`,
		`</div>`,
		`<div class="pane-modal" id="pane-modal-${i}" hidden></div>`,
		`<div class="pane-fx" id="pane-fx-${i}" hidden></div>`,
		`</section>`,
	].join("");
}

function renderPanes(ui: PageState): void {
	const sides = ui.state!.sides;
	const panes = $("#panes");
	panes.classList.toggle("compare", sides.length > 1);
	if (panes.children.length !== sides.length) {
		ui.drawn.forEach((_, k) => k.startsWith("#pane") && ui.drawn.delete(k));
		panes.innerHTML = sides.map((_, i) => paneSkeleton(i)).join("");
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

/** A caption's line: its icon, its text (`main`, then `small`) and its hint, as HTML. */
function captionLine(c: {
	cls: string;
	title?: string;
	icon: string;
	main: string;
	small?: string;
	hint?: string;
}): string {
	const title =
		c.title === undefined ? "" : ` title="${escapeHtml(c.title)}"`;
	return (
		`<div class="${c.cls}"${title}><span class="cap-icon">${c.icon}</span>` +
		`<span class="cap-text"><span class="cap-main">${c.main}</span>${c.small ?? ""}</span>` +
		`<span class="cap-hint">${c.hint ?? ""}</span></div>`
	);
}

/** The line over a pane: the step it plays (or played) and whether it's done. */
function captionHtml(ui: PageState, i: number, s: SideState): string {
	const gaveUp =
		s.gaveUp !== undefined
			? `<div class="gave-up">This way can't do it: ${escapeHtml(s.gaveUp)}</div>`
			: "";
	const c = ui.captions.get(i);
	if (!c)
		return ui.state!.flow.rows.length
			? captionLine({
					cls: "caption past",
					icon: "·",
					main: ui.captions.size
						? "waits"
						: "Next step plays the first step",
				}) + gaveUp
			: gaveUp;
	const hint = captionHint(c, ui.playing, !!ui.state!.flow.next);
	// the caption keeps its size whatever it says (the step list has the whole text), so
	// the chat under it doesn't move; the hint keeps its place even when empty
	const full = c.note ? `${c.text}\n${c.note}` : c.text;
	return (
		captionLine({
			cls: `caption ${c.status}${c.past ? " past" : ""}`,
			title: full,
			icon: CAPTION_ICON[c.status],
			main: escapeHtml(c.text),
			small: c.note ? `<small>${escapeHtml(c.note)}</small>` : "",
			hint,
		}) + gaveUp
	);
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
export function dock(ui: PageState, i: number): void {
	ui.docked = i;
	const slot = document.getElementById(`pane-composer-${i}`);
	if (!slot) return;
	for (const s of document.querySelectorAll(".pane-composer"))
		s.classList.toggle("docked", s === slot);
	slot.append($("#composer-area"));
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
