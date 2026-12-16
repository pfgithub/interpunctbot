// Jumping to a step: the server rebuilds the world and plays the moves before it without
// their animations; the captions then say where it landed.

import { cleanUp, clearMarks } from "../playback.ts";
import type { PageState } from "./page-state.ts";
import { send } from "./server.ts";
import { rowSteps } from "./state.ts";

/** Go to the start of a row of the step list (its first move), without the animations. */
export function seekTo(ui: PageState, row: number): void {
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
export function jumpTo(ui: PageState, to: number): void {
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

/** Once a jump ends, the captions say where it landed (and Next lights up). */
export function settleJump(ui: PageState): void {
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
