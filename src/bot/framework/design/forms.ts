// A message box in a form that takes a design code too (design.ts): what it starts with,
// the hint under it, and what was typed in it.

import {
	designGist,
	designSlots,
	mapDesignTexts,
	slotRow,
	starterDesign,
	type Design,
	type SlotName,
} from "../design";
import { readDesign } from "./check";
import { Text } from "../markup";
import type { Catalog } from "../i18n";
import {
	designCode,
	editorMarkdown,
	isDesignCode,
	readDesignCode,
} from "./code";
import { Plain, plainText } from "../i18n";

/** What a message box in a form starts with: the design's code, or the text. */
export function boxValue(text: string, design: Design | undefined): string;
export function boxValue(
	text: Plain | string,
	design: Design | undefined,
): Plain | string;
export function boxValue(
	text: Plain | string,
	design: Design | undefined,
): Plain | string {
	return design ? designCode(design) : text;
}

/**
 * The line under a message box that also takes a design code: how to make the message
 * fancy on the website, opened on `design` (or `text` in a box, with the bot's `blocks`
 * under it), and how to put a picture in.
 */
export function designHint(
	t: Catalog,
	text: string,
	design: Design | undefined,
	blocks: readonly SlotName[] = [],
): Text {
	const editor = editorMarkdown(
		t.framework.design.openInEditor,
		design ?? [...starterDesign(text), ...blocks.map(slotRow)],
	);
	return t.framework.design.hint(editor);
}

/**
 * What a message box says: plain text, or a design read from its code with `vet` applied to
 * each of its texts; or what's wrong with it, in `t`'s words. `text` is what summaries and
 * lists show: the text, or the design's texts one per line (🖼️ for a design of pictures only). `blocks`: the bot's blocks this
 * message has parts for; a design with another is refused.
 */
export function readBox(
	t: Catalog,
	typed: string,
	vet: (text: string) => string = (text) => text,
	blocks: readonly SlotName[] = [],
): { text: string; design?: Design } | { problem: Text } {
	const trimmed = typed.trim();
	if (!isDesignCode(trimmed)) return { text: vet(trimmed).trim() };
	const read = readDesignCode(t, trimmed);
	// a design's problem is plain text
	if (read instanceof Plain) return { problem: plainText(read) };
	const stray = designSlots(read).find((n) => !blocks.includes(n));
	if (stray)
		return {
			problem: t.framework.design.strayBlock(
				t.framework.design.blocks[stray],
			),
		};
	const design = mapDesignTexts(read, vet);
	return { text: designGist(design).trim() || "🖼️", design };
}

/** A stored design, if it still checks out (undefined for none or a broken one). */
export function storedDesign(raw: unknown): Design | undefined {
	if (raw === undefined) return undefined;
	const d = readDesign(raw);
	return typeof d === "function" ? undefined : d;
}
