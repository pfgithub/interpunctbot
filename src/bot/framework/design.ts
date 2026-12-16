// A design is a fancy message (Discord's components v2: boxes,
// sections, pictures, separators and link buttons) made on the website's editor. The
// editor and the bot share no server: the editor gives a code and it is pasted in Discord: "ipd1." then the components' JSON, deflated and in base64url.
//
// Only what can be shown is kept: a box (container), text, a section with a picture or a
// link button beside it, a picture gallery, a separator, and rows of link buttons. Within
// Discord's limits: 40 parts and 4000 characters of text.
//
// This file is what a design is (its parts as Discord's JSON) and what is in one; design/
// has the rest: check.ts (reading raw components), code.ts (the code and editor links),
// render.ts (a design as a Layout), forms.ts (a form's message box) and posted.ts (a
// posted message as a design).

import { isRecord } from "../../lib/is-record";
import { SLOT_ID, SLOTS, type SlotName } from "./design-code";

export { SLOTS, type SlotName };

type SlotButton = { type: 2; style: 2; label: string; custom_id: string };

/** The block for the bot's part `name`. */
export function slotRow(name: SlotName): Inner {
	return {
		type: 1,
		components: [
			{
				type: 2,
				style: 2,
				label: SLOTS[name],
				custom_id: SLOT_ID + name,
			},
		],
	};
}

/**
 * The part's name in a row's first component's custom_id, if that is one of the bot's
 * slots (known to this version or not).
 */
export function slotIdIn(p: { components?: unknown }): string | undefined {
	const first: unknown = Array.isArray(p.components)
		? p.components[0]
		: undefined;
	const id = str(obj(first)?.custom_id);
	return id?.startsWith(SLOT_ID) ? id.slice(SLOT_ID.length) : undefined;
}

/** Which of the bot's parts the part is a block for, if it's one. */
export function slotOf(p: {
	type: number;
	components?: unknown;
}): SlotName | undefined {
	if (
		p.type !== 1 ||
		!Array.isArray(p.components) ||
		p.components.length !== 1
	)
		return undefined;
	const name = slotIdIn(p);
	return name !== undefined && Object.hasOwn(SLOTS, name)
		? (name as SlotName)
		: undefined;
}

export type Emoji = { id?: string; name?: string; animated?: boolean };
export type LinkButton = {
	type: 2;
	style: 5;
	url: string;
	label?: string;
	emoji?: Emoji;
};
export type MediaJson = {
	media: { url: string };
	description?: string;
	spoiler?: boolean;
};
export type TextJson = { type: 10; content: string };
export type Inner =
	| TextJson
	| {
			type: 9;
			components: TextJson[];
			accessory: LinkButton | ({ type: 11 } & MediaJson);
	  }
	| { type: 12; items: MediaJson[] }
	| { type: 14; divider?: boolean; spacing?: 1 | 2 }
	/** a row of link buttons, or one of the bot's blocks (one slot button: `slotRow`) */
	| { type: 1; components: (LinkButton | SlotButton)[] };
export type Part =
	| Inner
	| {
			type: 17;
			accent_color?: number;
			spoiler?: boolean;
			components: Inner[];
	  };
/** The parts of a fancy message, as Discord's JSON (checked: only what is listed above). */
export type Design = Part[];

/** `f` on each part, inside boxes too. */
function eachPart(design: Design, f: (p: Inner) => void): void {
	for (const p of design)
		if (p.type === 17) p.components.forEach(f);
		else f(p);
}

/** `f` on each part, inside boxes too: what it gives in its place; a box left empty goes. */
export function flatMapParts(design: Design, f: (p: Inner) => Inner[]): Design {
	return design.flatMap((p): Part[] => {
		if (p.type !== 17) return f(p);
		const inside = p.components.flatMap(f);
		return inside.length ? [{ ...p, components: inside }] : [];
	});
}

/** A row of the member's link buttons, not one of the bot's blocks. */
export function isLinkRow(
	p: Inner,
): p is { type: 1; components: LinkButton[] } {
	return p.type === 1 && !slotOf(p);
}

export const obj = (x: unknown) => (isRecord(x) ? x : undefined);
export const str = (x: unknown): string | undefined =>
	typeof x === "string" ? x : undefined;

/** A plain message as a design: its text in a box. */
export function starterDesign(text: string): Design {
	return [{ type: 17, components: [{ type: 10, content: text || " " }] }];
}

/** Every text of the design, in order. */
export function designTexts(design: Design): string[] {
	const out: string[] = [];
	eachPart(design, (p) => {
		if (p.type === 10) out.push(p.content);
		else if (p.type === 9) out.push(...p.components.map((t) => t.content));
	});
	return out;
}

/** The design with each text changed by `f`. */
export function mapDesignTexts(
	design: Design,
	f: (text: string) => string,
): Design {
	const t = (x: TextJson): TextJson => ({ type: 10, content: f(x.content) });
	const inner = (p: Inner): Inner => {
		switch (p.type) {
			case 10:
				return t(p);
			case 9:
				return { ...p, components: p.components.map(t) };
			default:
				return p;
		}
	};
	return design.map((p) =>
		p.type === 17
			? { ...p, components: p.components.map(inner) }
			: inner(p),
	);
}

/** The bot's blocks in the design, in order. */
export function designSlots(design: Design): SlotName[] {
	const out: SlotName[] = [];
	eachPart(design, (p) => {
		const slot = slotOf(p);
		if (slot) out.push(slot);
	});
	return out;
}

/** A design's texts as plain markdown (one per line): for summaries. */
export function designGist(design: Design): string {
	return designTexts(design).join("\n");
}
