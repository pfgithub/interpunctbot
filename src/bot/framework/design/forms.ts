// A message box in a form that takes a design code too (design.ts): what it starts with,
// the hint under it, and what was typed in it.

import {
	designGist,
	designSlots,
	mapDesignTexts,
	slotRow,
	SLOTS,
	starterDesign,
	type Design,
	type SlotName,
} from "../design";
import { checkDesign } from "./check";
import {
	designCode,
	editorMarkdown,
	isDesignCode,
	readDesignCode,
} from "./code";

/** What a message box in a form starts with: the design's code, or the text. */
export function boxValue(text: string, design: Design | undefined): string {
	return design ? designCode(design) : text;
}

/**
 * The line under a message box that also takes a design code: how to make the message
 * fancy on the website, opened on `design` (or `text` in a box, with the bot's `blocks`
 * under it), and how to put a picture in.
 */
export function designHint(
	text: string,
	design: Design | undefined,
	blocks: readonly SlotName[] = [],
): string {
	return `-# To make it fancy (boxes, pictures, link buttons): ${editorMarkdown(
		"open it in the editor on the website",
		design ?? [...starterDesign(text), ...blocks.map(slotRow)],
	)}, press **Copy design code**, and paste the code in the box above. For a picture: post it in Discord, then **Copy Media Link** from its menu (on a phone: hold it, **Share**, **Copy Link**) and paste that in the editor.`;
}

/**
 * What a message box says: plain text, or a design read from its code with `vet` applied to
 * each of its texts. `text` is what summaries and lists show: the text, or the design's
 * texts one per line (🖼️ for a design of pictures only). `blocks`: the bot's blocks this
 * message has parts for; a design with another is refused.
 */
export function readBox(
	typed: string,
	vet: (text: string) => string = (t) => t,
	blocks: readonly SlotName[] = [],
): { text: string; design?: Design } | { problem: string } {
	const trimmed = typed.trim();
	if (!isDesignCode(trimmed)) return { text: vet(trimmed).trim() };
	const read = readDesignCode(trimmed);
	if (typeof read === "string") return { problem: read };
	const stray = designSlots(read).find((n) => !blocks.includes(n));
	if (stray)
		return {
			problem: `The **${SLOTS[stray]}** block in that design isn't part of this message: take it out in the editor.`,
		};
	const design = mapDesignTexts(read, vet);
	return { text: designGist(design).trim() || "🖼️", design };
}

/** A stored design, if it still checks out (undefined for none or a broken one). */
export function storedDesign(raw: unknown): Design | undefined {
	if (raw === undefined) return undefined;
	const d = checkDesign(raw);
	return typeof d === "string" ? undefined : d;
}
