// Playing the flow: Next step animates a move (playback.ts) and then has the server run it;
// Play does that until the end; acting by hand takes over.

import {
	stepKind,
	type Step,
	type StepKind,
} from "../../../sim/flow/format.ts";
import type { Move, SideState } from "../../socket-messages.ts";
import { moveText, resultNote } from "../captions.ts";
import {
	afterRun,
	animate,
	cleanUp,
	clearMarks,
	click as clickAt,
	whileRunning,
} from "../playback.ts";
import type { PageState } from "./page-state.ts";
import { send } from "./server.ts";
import {
	sideAt,
	moveStep,
	visible,
	channelNamed,
	optionPrefix,
	commandList,
} from "./state.ts";
import { render } from "./page-view.ts";
import {
	closePopover,
	selectPopover,
	reactionPopover,
	messageMenu,
} from "./popovers.ts";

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
export async function nextMove(ui: PageState): Promise<void> {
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
export function takeOver(ui: PageState): void {
	if (!ui.anim && !ui.playing) return;
	ui.playing = false;
	ui.anim?.abort("takeover");
	render(ui);
}

export async function play(ui: PageState): Promise<void> {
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
