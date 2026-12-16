// The flow player's words (demo/ui/app.ts): the line over each pane, the caption of the
// step a side plays, and the Next step button. Plain strings and HTML, so they are checked
// without a browser (tests/unit/demo/ui/captions.test.ts).

import { escapeHtml } from "./markdown.ts";

/** A pane's caption: the step its side plays or played. */
export type Caption = {
	text: string;
	status: "playing" | "running" | "done" | "failed" | "stopped";
	note?: string;
	/** an earlier move's: shown dimmed */
	past?: boolean;
};

type PaneSide = {
	label: string;
	ref: string;
	status: "starting" | "ready" | "error";
	error?: string;
	busy: boolean;
};

const BUSY = '<span class="busy">bot working…</span>';

/** The line over a pane: which side it is (with more than one, or while it starts), and whether its bot is working. */
export function paneHeadHtml(s: PaneSide, sides: number): string {
	const busy = s.busy ? BUSY : "";
	if (sides === 1 && s.status === "ready") return busy;
	const error = s.error
		? ` <span class="bad">${escapeHtml(s.error)}</span>`
		: "";
	return `<b>${escapeHtml(s.label)}</b> ${escapeHtml(s.ref)}${busy && ` ${busy}`}${error}`;
}

/** What the caption's right end says: the Next step hint once a step is done, or that the bot is answering. */
export function captionHint(
	c: Caption,
	playing: boolean,
	hasNext: boolean,
): string {
	if (c.past) return "";
	if (c.status === "running") return "the bot is answering…";
	return c.status === "done" && !playing && hasNext ? "Next step →" : "";
}

/** A move's caption text: the step's, with "2/3 · " when its side plays several steps in a row. */
export function moveText(
	found: { text: string; count: number; nothing: boolean } | undefined,
	index: number,
): string {
	if (!found) return "";
	// a side with nothing to do shows why on the page, so the caption stays short
	const what = found.nothing ? "nothing to do on this side" : found.text;
	return found.count > 1 ? `${index + 1}/${found.count} · ${what}` : what;
}

/** A finished move's note: the step's own once it passed, the error once it failed. */
export function resultNote(
	ok: boolean,
	stepNote: string | undefined,
	error: string | undefined,
): { note?: string } {
	if (!ok) return { note: error ?? "" };
	return stepNote ? { note: stepNote } : {};
}

/** The Next step button's label. */
export function nextStepLabel(
	phase: "idle" | "animating" | "running",
	running: boolean,
): string {
	if (phase === "animating") return "Skip animation ⏭";
	return phase === "running" || running ? "Running…" : "Next step ▶";
}
