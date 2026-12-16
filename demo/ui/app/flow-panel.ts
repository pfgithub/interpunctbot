// The flow panel: the flow picker, the step list with where the flow is, its buttons, and
// the latency, both-sides switch and recording under it.

import { $ } from "../dom.ts";
import type { StepOutcome } from "../../socket-messages.ts";
import { escapeHtml } from "../markdown.ts";
import { nextStepLabel } from "../captions.ts";
import type { PageState } from "./page-state.ts";
import { draw } from "./draw.ts";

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

export function renderFlow(ui: PageState): void {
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
	const nextClass = `${ui.justDone && !stuck && !ui.playing ? "ready" : ""}${ui.phase === "animating" ? " skip" : ""}`;
	const nextDisabled =
		(stuck && ui.phase === "idle") || seeking || ui.phase === "running";
	const next =
		`<button data-act="next" class="${nextClass}" title="Plays the next step (→ or Space); during its animation, finishes it"` +
		`${nextDisabled ? " disabled" : ""}>${nextLabel}</button>`;
	draw(
		ui,
		"#flow-buttons",
		`<button data-act="reset" title="A new world, back at the first step">⟲ Restart</button>
		${next}
		${ui.playing ? '<button data-act="pause">Pause</button>' : `<button data-act="play"${stuck || busy ? " disabled" : ""}>Play</button>`}
		${flowHint(ui, seeking, handled, busy, done)}`,
	);
	draw(ui, "#flow-extra", flowExtraHtml(ui));
	keepDividerInView();
}

/**
 * The side that plays a user story's role: "after" on the last side, "before" on the first
 * when there are two; with one side nobody plays "before" (-1).
 */
function storySide(role: "before" | "after", sides: number): number {
	if (role === "after") return sides - 1;
	return sides === 2 ? 0 : -1;
}

/** The step list: each row, with the line where the flow is (`at`). */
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

/** A latency's field: "REST [  ] ms". */
function msInput(label: string, id: string, ms: number): string {
	return `<label>${label} <input id="${id}" type="number" min="0" value="${ms}"> ms</label>`;
}

/** The latency, both-sides switch and recording under the step list. */
function flowExtraHtml(ui: PageState): string {
	const st = ui.state!;
	return `<h3>Latency</h3>
		<div class="latency">${msInput("REST", "rest-ms", st.latency.restMs)}${msInput("gateway", "gateway-ms", st.latency.gatewayMs)}<button data-act="latency">Set</button></div>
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
