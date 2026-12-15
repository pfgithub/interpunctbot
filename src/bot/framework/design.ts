// A design is a fancy message (Discord's components v2: boxes,
// sections, pictures, separators and link buttons) made on the website's editor. The
// editor and the bot share no server: the editor gives a code and it is pasted in Discord: "ipd1." then the components' JSON, deflated and in base64url.
//
// Only what can be shown is kept: a box (container), text, a section with a picture or a
// link button beside it, a picture gallery, a separator, and rows of link buttons. Within
// Discord's limits: 40 parts and 4000 characters of text.

import { customEmojiMarkup } from "../../lib/emoji-markup";
import { isRecord } from "../../lib/is-record";
import { keysOf } from "../../lib/safekeys";
import {
	MAX_COMPONENTS,
	MAX_GALLERY_ITEMS,
	MAX_LABEL,
	MAX_LAYOUT_TEXT,
	MAX_MEDIA_DESCRIPTION,
	MAX_ROW_BUTTONS,
	MAX_SECTION_TEXTS,
} from "./limits";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { Text } from "./markup";
import type { Block, InnerBlock, Layout, Media } from "./layout";
import type { Button } from "./message";
import { DESIGN_PREFIX, SLOT_ID, SLOTS, type SlotName } from "./design-code";

export { SLOTS, type SlotName };

/** where the editor is (the demo opens its own) */
const EDITOR_URL = "https://interpunct.info/editor";

/** a code inflates to at most this many bytes of JSON */
const MAX_JSON_BYTES = 64 * 1024;
/** the longest editor link put in a message or a form's text; a longer one links the bare editor */
const MAX_EDITOR_LINK = 3000;

type SlotButton = { type: 2; style: 2; label: string; custom_id: string };

/** The block for the bot's part `name`. */
function slotRow(name: SlotName): Inner {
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

/** Which of the bot's parts the part is a block for, if it's one. */
/** The part's name in a row's first component's custom_id, if that is one of the bot's slots (known to this version or not). */
function slotIdIn(p: { components?: unknown }): string | undefined {
	const first: unknown = Array.isArray(p.components)
		? p.components[0]
		: undefined;
	const id = str(obj(first)?.custom_id);
	return id?.startsWith(SLOT_ID) ? id.slice(SLOT_ID.length) : undefined;
}

function slotOf(p: {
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

type Emoji = { id?: string; name?: string; animated?: boolean };
type LinkButton = {
	type: 2;
	style: 5;
	url: string;
	label?: string;
	emoji?: Emoji;
};
type MediaJson = {
	media: { url: string };
	description?: string;
	spoiler?: boolean;
};
type TextJson = { type: 10; content: string };
type Inner =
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
type Part =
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
function flatMapParts(design: Design, f: (p: Inner) => Inner[]): Design {
	return design.flatMap((p): Part[] => {
		if (p.type !== 17) return f(p);
		const inside = p.components.flatMap(f);
		return inside.length ? [{ ...p, components: inside }] : [];
	});
}

/** A row of the member's link buttons, not one of the bot's blocks. */
function isLinkRow(p: Inner): p is { type: 1; components: LinkButton[] } {
	return p.type === 1 && !slotOf(p);
}

const obj = (x: unknown) => (isRecord(x) ? x : undefined);
const str = (x: unknown): string | undefined =>
	typeof x === "string" ? x : undefined;

class Bad extends Error {}
/** What to tell the member; a declaration, so TypeScript knows nothing runs after a call. */
function bad(why: string): never {
	throw new Bad(why);
}

/**
 * A picture hosted by Discord (a file posted in a message, an avatar, an emoji), as a design
 * keeps it: without the signature (ex, is, hm) that makes a file's link expire, which
 * Discord doesn't need to show it in a message. Undefined for any other address: a design's
 * pictures come from Discord (Copy Media Link on a posted picture), which scans them
 * (sensitive.ts).
 */
export function pictureLink(url: string): string | undefined {
	let u: URL;
	try {
		u = new URL(url);
	} catch {
		return undefined;
	}
	if (
		u.protocol !== "https:" ||
		!["cdn.discordapp.com", "media.discordapp.net"].includes(u.hostname)
	)
		return undefined;
	for (const k of ["ex", "is", "hm"]) u.searchParams.delete(k);
	return u.toString();
}

/** Checks raw components and keeps only the fields a design uses. */
export function checkDesign(raw: unknown): Design | string {
	try {
		if (!Array.isArray(raw) || raw.length === 0)
			return "That design has nothing in it.";
		const reader = new DesignReader();
		const design = raw.map((x) => reader.part(x));
		if (
			reader.text === 0 &&
			!design.some((p) => p.type === 12 || p.type === 17)
		)
			return "That design has no text or pictures.";
		return design;
	} catch (e) {
		if (e instanceof Bad) return e.message;
		throw e;
	}
}

/**
 * Reads a design's parts as checkDesign does, counting the parts and the text against
 * Discord's limits; what doesn't fit throws Bad with what to tell the member.
 */
class DesignReader {
	private parts = 0;
	text = 0;

	private count(): void {
		this.parts += 1;
		if (this.parts > MAX_COMPONENTS)
			bad(`That design has more than ${MAX_COMPONENTS} parts.`);
	}

	private url(x: unknown, what: string): string {
		const u = str(x);
		if (!u || !/^https?:\/\/\S+$/.test(u))
			bad(`A ${what} in that design has no web address.`);
		return u;
	}

	private picture(x: unknown): string {
		return (
			pictureLink(this.url(x, "picture")) ??
			bad(
				"Pictures in a design have to be posted in Discord first: post the picture in any channel, then use its Copy Media Link (on a phone: hold it, Share, Copy Link).",
			)
		);
	}

	private textPart(x: unknown): TextJson {
		const o = obj(x);
		const content = str(o?.content);
		if (o?.type !== 10 || content === undefined)
			bad("A section in that design has something that isn't text.");
		this.count();
		this.text += content.length;
		if (this.text > MAX_LAYOUT_TEXT)
			bad(
				`That design has more than ${MAX_LAYOUT_TEXT} characters of text.`,
			);
		return { type: 10, content };
	}

	private media(x: unknown): MediaJson {
		const o = obj(x) ?? {};
		const m: MediaJson = {
			media: { url: this.picture(obj(o.media)?.url) },
		};
		const description = str(o.description);
		if (description)
			m.description = description.slice(0, MAX_MEDIA_DESCRIPTION);
		if (o.spoiler === true) m.spoiler = true;
		return m;
	}

	private linkButton(x: unknown): LinkButton {
		const o = obj(x);
		if (o?.type !== 2) bad("That design has something that isn't a part.");
		if (o.style !== 5 || !o.url)
			bad(
				"Buttons in a design can only be links, or inter·punct's own blocks from the editor: the bot doesn't know what another button would do.",
			);
		this.count();
		const b: LinkButton = {
			type: 2,
			style: 5,
			url: this.url(o.url, "button"),
		};
		const label = str(o.label);
		if (label) b.label = label.slice(0, MAX_LABEL);
		const e = obj(o.emoji);
		if (e) {
			const emoji: Emoji = {};
			const id = str(e.id);
			if (id && /^\d+$/.test(id)) emoji.id = id;
			const name = str(e.name);
			if (name) emoji.name = name;
			if (e.animated === true) emoji.animated = true;
			if (emoji.id || emoji.name) b.emoji = emoji;
		}
		if (!b.label && !b.emoji)
			bad("A link button in that design has no label.");
		return b;
	}

	private section(o: Record<string, unknown>): Inner {
		this.count();
		const texts = Array.isArray(o.components) ? o.components : [];
		if (texts.length < 1 || texts.length > MAX_SECTION_TEXTS)
			bad(
				`A section in that design needs 1 to ${MAX_SECTION_TEXTS} texts.`,
			);
		const a = obj(o.accessory);
		let accessory: (Inner & { type: 9 })["accessory"];
		if (a?.type === 11) {
			this.count();
			accessory = { type: 11, ...this.media(a) };
		} else accessory = this.linkButton(a);
		return {
			type: 9,
			components: texts.map((t) => this.textPart(t)),
			accessory,
		};
	}

	private row(o: Record<string, unknown>): Inner {
		const slot = slotOf(o as { type: number });
		if (slot) {
			this.count();
			this.count();
			return slotRow(slot);
		}
		if (slotIdIn(o) !== undefined)
			bad(
				"That design has a block of inter·punct's that this version doesn't know.",
			);
		this.count();
		const buttons = Array.isArray(o.components) ? o.components : [];
		if (buttons.length < 1 || buttons.length > MAX_ROW_BUTTONS)
			bad(`A row in that design needs 1 to ${MAX_ROW_BUTTONS} buttons.`);
		return {
			type: 1,
			components: buttons.map((b) => this.linkButton(b)),
		};
	}

	/** A part that can be in a box. */
	private inner(x: unknown): Inner {
		const o = obj(x);
		switch (o?.type) {
			case 10:
				return this.textPart(o);
			case 9:
				return this.section(o);
			case 12: {
				this.count();
				const items = Array.isArray(o.items) ? o.items : [];
				if (items.length < 1 || items.length > MAX_GALLERY_ITEMS)
					bad(
						`A gallery in that design needs 1 to ${MAX_GALLERY_ITEMS} pictures.`,
					);
				return { type: 12, items: items.map((m) => this.media(m)) };
			}
			case 14: {
				this.count();
				const s: Inner & { type: 14 } = { type: 14 };
				if (o.divider === false) s.divider = false;
				if (o.spacing === 2) s.spacing = 2;
				return s;
			}
			case 1:
				return this.row(o);
			case 17:
				return bad("A box in that design has another box in it.");
			default:
				return bad(
					"That design has a part the bot can't show (only text, sections, pictures, separators, boxes and link buttons).",
				);
		}
	}

	/** A top-level part: a box of parts, or a part. */
	part(x: unknown): Part {
		const o = obj(x);
		if (o?.type !== 17) return this.inner(x);
		this.count();
		const c: Part & { type: 17 } = {
			type: 17,
			components: (Array.isArray(o.components) ? o.components : []).map(
				(p) => this.inner(p),
			),
		};
		if (typeof o.accent_color === "number")
			c.accent_color = Math.max(
				0,
				Math.min(0xffffff, o.accent_color | 0),
			);
		if (o.spoiler === true) c.spoiler = true;
		return c;
	}
}

export function isDesignCode(text: string): boolean {
	return text.trim().startsWith(DESIGN_PREFIX);
}

/** The design in a code from the editor, or why it can't be read. */
export function readDesignCode(code: string): Design | string {
	const body = code.trim().slice(DESIGN_PREFIX.length).replace(/\s+/g, "");
	let raw: unknown;
	try {
		const json = inflateRawSync(Buffer.from(body, "base64url"), {
			maxOutputLength: MAX_JSON_BYTES,
		}).toString("utf-8");
		raw = JSON.parse(json);
	} catch {
		return "That design code is cut short or changed: copy it from the website again.";
	}
	return checkDesign(raw);
}

export function designCode(design: Design): string {
	return (
		DESIGN_PREFIX +
		deflateRawSync(Buffer.from(JSON.stringify(design), "utf-8"), {
			level: 9,
		}).toString("base64url")
	);
}

/** The editor, opened on `design`. */
export function editorLink(design: Design): string {
	return `${EDITOR_URL}#${designCode(design)}`;
}

/**
 * A markdown link to the editor opened on `design`; to the bare editor if that link would
 * be too long for a message or a form's text.
 */
export function editorMarkdown(label: string, design: Design): string {
	const link = editorLink(design);
	return `[${label}](${link.length <= MAX_EDITOR_LINK ? link : EDITOR_URL})`;
}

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

function emojiString(e: Emoji | undefined): string | undefined {
	if (!e) return undefined;
	if (e.id) return customEmojiMarkup({ ...e, id: e.id, name: e.name ?? "_" });
	return e.name;
}

/** A design's media as the framework's Media. */
function mediaOf(m: MediaJson): Media {
	return {
		url: m.media.url,
		...(m.description ? { description: m.description } : {}),
		...(m.spoiler ? { spoiler: true } : {}),
	};
}

function linkButtonOf(b: LinkButton): Button<never> {
	const emoji = emojiString(b.emoji);
	return {
		type: "button",
		url: b.url,
		...(b.label ? { label: b.label } : {}),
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

// ---------------------------------------------------------------- forms and posted messages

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
 * can't be read.
 */
export function postedDesign(m: {
	content: string;
	rows?: readonly unknown[];
	layout?: readonly unknown[];
}): Design | string {
	const block = slotRow("row");
	const swap = (p: unknown) => (isBotRow(p) ? [block] : [p]);
	if (m.layout) return checkDesign(mapPosted(m.layout, swap));
	return checkDesign([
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

/** The design without the bot's blocks: for a message that has no parts of the bot's. */
export function dropBlocks(design: Design): Design {
	return flatMapParts(design, (p) => (slotOf(p) ? [] : [p]));
}
