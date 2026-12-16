// The flow player's words (demo/ui/captions.ts): the line over each pane, a step's caption
// and the Next step button.

import { describe, expect, it } from "vitest";
import {
	captionHint,
	moveText,
	nextStepLabel,
	paneHeadHtml,
	resultNote,
	type Caption,
} from "../../../../demo/ui/captions";

describe("pane head", () => {
	const side = {
		label: "main",
		ref: "abc <1>",
		status: "ready" as const,
		busy: false,
	};
	it("names the side when there are two, or while it isn't ready", () => {
		expect(paneHeadHtml(side, 2)).toBe("<b>main</b> abc &lt;1&gt;");
		expect(paneHeadHtml({ ...side, status: "starting" }, 1)).toBe(
			"<b>main</b> abc &lt;1&gt;",
		);
		expect(
			paneHeadHtml(
				{ ...side, busy: true, status: "error", error: "no <build>" },
				1,
			),
		).toBe(
			'<b>main</b> abc &lt;1&gt; <span class="busy">bot working…</span> <span class="bad">no &lt;build&gt;</span>',
		);
	});
	it("one ready side: only whether its bot is working", () => {
		expect(paneHeadHtml(side, 1)).toBe("");
		expect(paneHeadHtml({ ...side, busy: true }, 1)).toBe(
			'<span class="busy">bot working…</span>',
		);
	});
});

describe("caption", () => {
	const c = (over: Partial<Caption>): Caption => ({
		text: "t",
		status: "done",
		...over,
	});
	it("hints Next step once done, with a next step and not playing", () => {
		expect(captionHint(c({}), false, true)).toBe("Next step →");
		expect(captionHint(c({}), true, true)).toBe("");
		expect(captionHint(c({}), false, false)).toBe("");
		expect(captionHint(c({ past: true }), false, true)).toBe("");
	});
	it("says the bot is answering while it runs", () => {
		expect(captionHint(c({ status: "running" }), false, true)).toBe(
			"the bot is answering…",
		);
		expect(
			captionHint(c({ status: "running", past: true }), false, true),
		).toBe("");
		expect(captionHint(c({ status: "failed" }), false, true)).toBe("");
	});
	it("a move's text, numbered when its side plays several", () => {
		expect(moveText(undefined, 0)).toBe("");
		expect(moveText({ text: "send", count: 1, nothing: false }, 0)).toBe(
			"send",
		);
		expect(moveText({ text: "send", count: 3, nothing: false }, 1)).toBe(
			"2/3 · send",
		);
		expect(moveText({ text: "send", count: 1, nothing: true }, 0)).toBe(
			"nothing to do on this side",
		);
		expect(moveText({ text: "send", count: 2, nothing: true }, 0)).toBe(
			"1/2 · nothing to do on this side",
		);
	});
	it("a finished move's note", () => {
		expect(resultNote(true, "see above", "boom")).toEqual({
			note: "see above",
		});
		expect(resultNote(true, undefined, "boom")).toEqual({});
		expect(resultNote(false, "see above", "boom")).toEqual({
			note: "boom",
		});
		expect(resultNote(false, "see above", undefined)).toEqual({ note: "" });
	});
});

describe("Next step button", () => {
	it("skips an animation, waits for a run, else plays the next step", () => {
		expect(nextStepLabel("animating", true)).toBe("Skip animation ⏭");
		expect(nextStepLabel("running", false)).toBe("Running…");
		expect(nextStepLabel("idle", true)).toBe("Running…");
		expect(nextStepLabel("idle", false)).toBe("Next step ▶");
	});
});
