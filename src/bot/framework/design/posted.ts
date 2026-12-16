// A posted message as a design (design.ts), with the bot's own rows as its blocks, and
// designs changed for one: link rows taken out, rows as one block, blocks dropped.

import type { InnerBlock } from "../layout";
import {
	flatMapParts,
	isLinkRow,
	obj,
	slotOf,
	slotRow,
	starterDesign,
	type Design,
	type SlotName,
} from "../design";
import { checkDesign } from "./check";
import type { Catalog, Plain } from "../i18n";
import { emojiString } from "./render";

/**
 * A row of the bot's own on a posted message: one with a button that isn't a link, or a
 * menu (role buttons, a ticket's Close and rank menu, Open a ticket).
 */
function isBotRow(part: unknown): boolean {
	const o = obj(part);
	if (o?.type !== 1 || !Array.isArray(o.components)) return false;
	return o.components.some((c) => {
		const b = obj(c);
		return b?.type !== 2 || b.style !== 5;
	});
}

/** `f` on each part of a posted message's JSON, inside boxes too: what it gives in its place. */
function mapPosted(
	parts: readonly unknown[],
	f: (part: unknown) => unknown[],
): unknown[] {
	return parts.flatMap((p) => {
		const o = obj(p);
		return o?.type === 17 && Array.isArray(o.components)
			? [{ ...o, components: o.components.flatMap(f) }]
			: f(p);
	});
}

/**
 * A posted message's design (`content` and `rows` for a plain one, `layout` for a fancy
 * one), with an inter·punct's buttons block where each of the bot's own rows is; or why it
 * can't be read, in `t`'s words.
 */
export function postedDesign(
	t: Catalog,
	m: {
		content: string;
		rows?: readonly unknown[];
		layout?: readonly unknown[];
	},
): Design | Plain {
	const block = slotRow("row");
	const swap = (p: unknown) => (isBotRow(p) ? [block] : [p]);
	if (m.layout) return checkDesign(t, mapPosted(m.layout, swap));
	return checkDesign(t, [
		...(m.content ? starterDesign(m.content) : []),
		...(m.rows ?? []).flatMap(swap),
	]);
}

/** A posted message's own rows (see `postedDesign`), in order, as Discord gave them. */
export function postedRows(m: {
	rows?: readonly unknown[];
	layout?: readonly unknown[];
}): InnerBlock<never>[] {
	const out: InnerBlock<never>[] = [];
	mapPosted(m.layout ?? m.rows ?? [], (p) => {
		if (isBotRow(p)) out.push({ type: "kept", json: p });
		return [];
	});
	return out;
}

/**
 * The design without its rows of link buttons, inside boxes too, and those buttons: for a
 * message whose own buttons hold its links too (role buttons). The bot's blocks stay.
 */
export function takeLinkRows(design: Design): {
	design: Design;
	links: { label: string; emoji?: string; url: string }[];
} {
	const links: { label: string; emoji?: string; url: string }[] = [];
	const out = flatMapParts(design, (p) => {
		if (!isLinkRow(p)) return [p];
		for (const b of p.components) {
			// as linkButtonOf keeps it: <a:name:id> for a custom emoji, so an animated one stays animated
			const emoji = emojiString(b.emoji);
			links.push({
				label: b.label ?? "",
				...(emoji ? { emoji } : {}),
				url: b.url,
			});
		}
		return [];
	});
	return { design: out, links };
}

/**
 * The design with one block for the bot's part `name` where its first row is (a posted
 * message's rows read back), or the design as it is when it has none.
 */
export function rowsAsBlock(design: Design, name: SlotName): Design {
	let placed = false;
	return flatMapParts(design, (p) => {
		if (p.type !== 1) return [p];
		if (placed) return [];
		placed = true;
		return [slotRow(name)];
	});
}

/**
 * The design with each of the posted message's own rows (`postedDesign`'s blocks) as the
 * bot's part `name`, where they are: for a message whose rows are all that part's (Open a
 * ticket). Its link rows stay.
 */
export function ownRowsAs(design: Design, name: SlotName): Design {
	return flatMapParts(design, (p) =>
		slotOf(p) === "row" ? [slotRow(name)] : [p],
	);
}

/** The design without the bot's blocks: for a message that has no parts of the bot's. */
export function dropBlocks(design: Design): Design {
	return flatMapParts(design, (p) => (slotOf(p) ? [] : [p]));
}
