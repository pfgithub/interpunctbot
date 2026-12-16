// A design as the framework's Layout (design.ts), with the bot's parts in its blocks.

import { customEmojiMarkup } from "../../../lib/emoji-markup";
import { keysOf } from "../../../lib/safekeys";
import type { Text } from "../markup";
import { userPlain } from "../i18n";
import type { Block, InnerBlock, Layout, Media } from "../layout";
import type { Button } from "../message";
import {
	SLOTS,
	slotOf,
	type Design,
	type Emoji,
	type Inner,
	type LinkButton,
	type MediaJson,
	type SlotName,
} from "../design";

export function emojiString(e: Emoji | undefined): string | undefined {
	if (!e) return undefined;
	if (e.id) return customEmojiMarkup({ ...e, id: e.id, name: e.name ?? "_" });
	return e.name;
}

/** A design's media as the framework's Media. */
function mediaOf(m: MediaJson): Media {
	return {
		url: m.media.url,
		...(m.description ? { description: userPlain(m.description) } : {}),
		...(m.spoiler ? { spoiler: true } : {}),
	};
}

function linkButtonOf(b: LinkButton): Button<never> {
	const emoji = emojiString(b.emoji);
	return {
		type: "button",
		url: b.url,
		...(b.label ? { label: userPlain(b.label) } : {}),
		...(emoji ? { emoji } : {}),
	};
}

/** The bot's parts for a design's blocks: `row` blocks take one each, in order; the others all. */
export type SlotFill = Partial<Record<SlotName, InnerBlock<never>[]>>;

/**
 * The design as a message; `text` turns each text's markdown into Text (fills and pings).
 * Each of the bot's blocks gets its part from `fill` (none: the block goes); a part the
 * design has no block for goes at the end.
 */
export function designLayout(
	design: Design,
	text: (markdown: string) => Text,
	fill: SlotFill = {},
): Layout {
	const left: SlotFill = Object.fromEntries(
		Object.entries(fill).map(([k, v]) => [k, [...v]]),
	);
	const inner = (p: Inner): InnerBlock<never>[] => {
		switch (p.type) {
			case 10:
				return [{ type: "text", text: text(p.content) }];
			case 9:
				return [
					{
						type: "section",
						texts: p.components.map((t) => text(t.content)),
						accessory:
							p.accessory.type === 11
								? {
										type: "thumbnail",
										...mediaOf(p.accessory),
									}
								: linkButtonOf(p.accessory),
					},
				];
			case 12:
				return [{ type: "gallery", items: p.items.map(mediaOf) }];
			case 14:
				return [
					{
						type: "separator",
						...(p.divider === false ? { divider: false } : {}),
						...(p.spacing === 2
							? { spacing: "large" as const }
							: {}),
					},
				];
			case 1: {
				const slot = slotOf(p);
				if (!slot)
					return [
						{
							type: "row",
							row: (p.components as LinkButton[]).map(
								linkButtonOf,
							),
						},
					];
				const parts = left[slot] ?? [];
				delete left[slot];
				if (slot !== "row" || parts.length <= 1) return parts;
				left.row = parts.slice(1);
				return parts.slice(0, 1);
			}
		}
	};
	const blocks: Block<never>[] = design.flatMap((p): Block<never>[] => {
		if (p.type !== 17) return inner(p);
		const inside = p.components.flatMap(inner);
		// a box left empty (only blocks with nothing to show) goes
		return inside.length
			? [
					{
						type: "container",
						blocks: inside,
						...(p.accent_color !== undefined
							? { accent: p.accent_color }
							: {}),
						...(p.spoiler ? { spoiler: true } : {}),
					},
				]
			: [];
	});
	for (const name of keysOf(SLOTS)) blocks.push(...(left[name] ?? []));
	return { layout: blocks };
}
