// UX PROPOSAL (branch only): a design is a fancy message (Discord's components v2: boxes,
// sections, pictures, separators and link buttons) made on the website's editor. There is
// no server between the website and the bot yet, so the editor gives a code and it is
// pasted in Discord: "ipd1." then the components' JSON, deflated and in base64url.
//
// Only what can be shown is kept: a box (container), text, a section with a picture or a
// link button beside it, a picture gallery, a separator, and rows of link buttons. Within
// Discord's limits: 40 parts and 4000 characters of text.

import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { Text } from "./markup";
import type { Block, InnerBlock, Layout, Media } from "./layout";
import type { Button } from "./message";

export const DESIGN_PREFIX = "ipd1.";
/** where the editor is (the demo opens its own) */
export const EDITOR_URL = "https://interpunct.info/editor";

const MAX_PARTS = 40;
const MAX_TEXT = 4000;
/** a code inflates to at most this much JSON */
const MAX_JSON = 64 * 1024;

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
	| { type: 1; components: LinkButton[] };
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

type J = Record<string, unknown>;
const obj = (x: unknown): J | undefined =>
	x && typeof x === "object" && !Array.isArray(x) ? (x as J) : undefined;
const str = (x: unknown): string | undefined =>
	typeof x === "string" ? x : undefined;

class Bad extends Error {}
const bad = (why: string): never => {
	throw new Bad(why);
};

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
		let parts = 0;
		let text = 0;
		const count = () => {
			parts += 1;
			if (parts > MAX_PARTS)
				bad(`That design has more than ${MAX_PARTS} parts.`);
		};
		const url = (x: unknown, what: string): string => {
			const u = str(x);
			if (!u || !/^https?:\/\/\S+$/.test(u))
				bad(`A ${what} in that design has no web address.`);
			return u!;
		};
		const picture = (x: unknown): string =>
			pictureLink(url(x, "picture")) ??
			bad(
				"Pictures in a design have to be posted in Discord first: post the picture in any channel, then use its Copy Media Link (on a phone: hold it, Share, Copy Link).",
			);
		const textPart = (x: unknown): TextJson => {
			const o = obj(x);
			const content = str(o?.content);
			if (o?.type !== 10 || content === undefined)
				bad("A section in that design has something that isn't text.");
			count();
			text += content!.length;
			if (text > MAX_TEXT)
				bad(
					`That design has more than ${MAX_TEXT} characters of text.`,
				);
			return { type: 10, content: content! };
		};
		const media = (x: unknown): MediaJson => {
			const o = obj(x) ?? {};
			const m: MediaJson = {
				media: { url: picture(obj(o.media)?.url) },
			};
			const description = str(o.description);
			if (description) m.description = description.slice(0, 1024);
			if (o.spoiler === true) m.spoiler = true;
			return m;
		};
		const linkButton = (x: unknown): LinkButton => {
			const o = obj(x);
			if (o?.type !== 2)
				bad("That design has something that isn't a part.");
			if (o!.style !== 5 || !o!.url)
				bad(
					"Buttons in a design can only be links: the bot doesn't know what another button would do.",
				);
			count();
			const b: LinkButton = {
				type: 2,
				style: 5,
				url: url(o!.url, "button"),
			};
			const label = str(o!.label);
			if (label) b.label = label.slice(0, 80);
			const e = obj(o!.emoji);
			if (e) {
				const emoji: Emoji = {};
				if (str(e.id) && /^\d+$/.test(e.id as string))
					emoji.id = e.id as string;
				if (str(e.name)) emoji.name = e.name as string;
				if (e.animated === true) emoji.animated = true;
				if (emoji.id || emoji.name) b.emoji = emoji;
			}
			if (!b.label && !b.emoji)
				bad("A link button in that design has no label.");
			return b;
		};
		const inner = (x: unknown): Inner => {
			const o = obj(x);
			switch (o?.type) {
				case 10:
					return textPart(o);
				case 9: {
					count();
					const texts = Array.isArray(o.components)
						? o.components
						: [];
					if (texts.length < 1 || texts.length > 3)
						bad("A section in that design needs 1 to 3 texts.");
					const a = obj(o.accessory);
					let accessory: (Inner & { type: 9 })["accessory"];
					if (a?.type === 11) {
						count();
						accessory = { type: 11, ...media(a) };
					} else accessory = linkButton(a);
					return {
						type: 9,
						components: texts.map(textPart),
						accessory,
					};
				}
				case 12: {
					count();
					const items = Array.isArray(o.items) ? o.items : [];
					if (items.length < 1 || items.length > 10)
						bad("A gallery in that design needs 1 to 10 pictures.");
					return { type: 12, items: items.map(media) };
				}
				case 14: {
					count();
					const s: Inner & { type: 14 } = { type: 14 };
					if (o.divider === false) s.divider = false;
					if (o.spacing === 2) s.spacing = 2;
					return s;
				}
				case 1: {
					count();
					const buttons = Array.isArray(o.components)
						? o.components
						: [];
					if (buttons.length < 1 || buttons.length > 5)
						bad("A row in that design needs 1 to 5 buttons.");
					return { type: 1, components: buttons.map(linkButton) };
				}
				case 17:
					return bad("A box in that design has another box in it.");
				default:
					return bad(
						"That design has a part the bot can't show (only text, sections, pictures, separators, boxes and link buttons).",
					);
			}
		};
		const design = raw.map((x): Part => {
			const o = obj(x);
			if (o?.type !== 17) return inner(x);
			count();
			const c: Part & { type: 17 } = {
				type: 17,
				components: (Array.isArray(o.components)
					? o.components
					: []
				).map(inner),
			};
			if (typeof o.accent_color === "number")
				c.accent_color = Math.max(
					0,
					Math.min(0xffffff, o.accent_color | 0),
				);
			if (o.spoiler === true) c.spoiler = true;
			return c;
		});
		if (text === 0 && !design.some((p) => p.type === 12 || p.type === 17))
			return "That design has no text or pictures.";
		return design;
	} catch (e) {
		if (e instanceof Bad) return e.message;
		throw e;
	}
}

export function isDesignCode(text: string): boolean {
	return text.trim().startsWith(DESIGN_PREFIX);
}

/** The design in a code from the editor, or why it can't be read. */
export function readDesignCode(code: string): Design | string {
	const body = code.trim().slice(DESIGN_PREFIX.length).replace(/\s+/g, "");
	let json: string;
	try {
		json = inflateRawSync(Buffer.from(body, "base64url"), {
			maxOutputLength: MAX_JSON,
		}).toString("utf-8");
	} catch {
		return "That design code is cut short or changed: copy it from the website again.";
	}
	let raw: unknown;
	try {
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
	return `[${label}](${link.length <= 3000 ? link : EDITOR_URL})`;
}

/** A plain message as a design: its text in a box. */
export function starterDesign(text: string): Design {
	return [{ type: 17, components: [{ type: 10, content: text || " " }] }];
}

/** Every text of the design, in order. */
export function designTexts(design: Design): string[] {
	const out: string[] = [];
	const inner = (p: Inner) => {
		if (p.type === 10) out.push(p.content);
		else if (p.type === 9) out.push(...p.components.map((t) => t.content));
	};
	for (const p of design)
		if (p.type === 17) p.components.forEach(inner);
		else inner(p);
	return out;
}

/** The design with each text changed by `f`. */
export function mapDesignTexts(
	design: Design,
	f: (text: string) => string,
): Design {
	const t = (x: TextJson): TextJson => ({ type: 10, content: f(x.content) });
	const inner = (p: Inner): Inner =>
		p.type === 10
			? t(p)
			: p.type === 9
				? { ...p, components: p.components.map(t) }
				: p;
	return design.map((p) =>
		p.type === 17
			? { ...p, components: p.components.map(inner) }
			: inner(p),
	);
}

function emojiString(e: Emoji | undefined): string | undefined {
	if (!e) return undefined;
	if (e.id) return `<${e.animated ? "a" : ""}:${e.name ?? "_"}:${e.id}>`;
	return e.name;
}

function wireMedia(m: MediaJson): Media {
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

/** The design as a message; `text` turns each text's markdown into Text (fills and pings). */
export function designLayout(
	design: Design,
	text: (markdown: string) => Text,
): Layout {
	const inner = (p: Inner): InnerBlock<never> => {
		switch (p.type) {
			case 10:
				return { type: "text", text: text(p.content) };
			case 9:
				return {
					type: "section",
					texts: p.components.map((t) => text(t.content)),
					accessory:
						p.accessory.type === 11
							? { type: "thumbnail", ...wireMedia(p.accessory) }
							: linkButtonOf(p.accessory),
				};
			case 12:
				return { type: "gallery", items: p.items.map(wireMedia) };
			case 14:
				return {
					type: "separator",
					...(p.divider === false ? { divider: false } : {}),
					...(p.spacing === 2 ? { spacing: "large" as const } : {}),
				};
			case 1:
				return { type: "row", row: p.components.map(linkButtonOf) };
		}
	};
	const blocks: Block<never>[] = design.map((p) =>
		p.type === 17
			? {
					type: "container",
					blocks: p.components.map(inner),
					...(p.accent_color !== undefined
						? { accent: p.accent_color }
						: {}),
					...(p.spoiler ? { spoiler: true } : {}),
				}
			: inner(p),
	);
	return { layout: blocks };
}

/** A design's texts as plain markdown (one per line): for summaries. */
export function designGist(design: Design): string {
	return designTexts(design).join("\n");
}

/** How many components Discord counts for the design: every part, inside boxes too. */
export function designSize(design: Design): number {
	const inner = (p: Inner): number =>
		p.type === 9
			? 2 + p.components.length
			: p.type === 1
				? 1 + p.components.length
				: 1;
	return design.reduce(
		(n, p) =>
			n +
			(p.type === 17
				? 1 + p.components.reduce((m, q) => m + inner(q), 0)
				: inner(p)),
		0,
	);
}

// ---------------------------------------------------------------- forms and posted messages

/** What a message box in a form starts with: the design's code, or the text. */
export function boxValue(text: string, design: Design | undefined): string {
	return design ? designCode(design) : text;
}

/**
 * The line under a message box that also takes a design code: how to make the message
 * fancy on the website, opened on `design` (or `text` in a box), and how to put a picture in.
 */
export function designHint(text: string, design: Design | undefined): string {
	return `-# To make it fancy (boxes, pictures, link buttons): ${editorMarkdown(
		"open it in the editor on the website",
		design ?? starterDesign(text),
	)}, press **Copy design code**, and paste the code in the box above. For a picture: post it in Discord, then **Copy Media Link** from its menu (on a phone: hold it, **Share**, **Copy Link**) and paste that in the editor.`;
}

/**
 * What a message box says: plain text, or a design read from its code with `vet` applied to
 * each of its texts. `text` is what summaries and lists show: the text, or the design's
 * texts one per line (🖼️ for a design of pictures only).
 */
export function readBox(
	typed: string,
	vet: (text: string) => string = (t) => t,
): { text: string; design?: Design } | { problem: string } {
	const trimmed = typed.trim();
	if (!isDesignCode(trimmed)) return { text: vet(trimmed).trim() };
	const read = readDesignCode(trimmed);
	if (typeof read === "string") return { problem: read };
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
 * menu (role buttons, a ticket's Close, Open a ticket). They aren't part of its design.
 */
function isBotRow(part: unknown): boolean {
	const o = obj(part);
	if (o?.type !== 1 || !Array.isArray(o.components)) return false;
	return o.components.some((c) => {
		const b = obj(c);
		return b?.type !== 2 || b.style !== 5;
	});
}

/** A posted fancy message's design, without the bot's own rows; or why it can't be read. */
export function postedDesign(layout: readonly unknown[]): Design | string {
	return checkDesign(layout.filter((p) => !isBotRow(p)));
}

/**
 * The design without its rows of link buttons outside boxes, and those buttons: for a
 * message whose own buttons go under its design (role buttons), which keeps them with its own.
 */
export function takeLinkRows(design: Design): {
	design: Design;
	links: { label: string; emoji?: string; url: string }[];
} {
	const links = design.flatMap((p) =>
		p.type === 1
			? p.components.map((b) => {
					const emoji = b.emoji?.id ?? b.emoji?.name;
					return {
						label: b.label ?? "",
						...(emoji ? { emoji } : {}),
						url: b.url,
					};
				})
			: [],
	);
	return { design: design.filter((p) => p.type !== 1), links };
}
