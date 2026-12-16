// Checking a design's raw components (design.ts): only the parts and fields a design can
// have, within Discord's limits, with its pictures hosted by Discord.

import {
	MAX_COMPONENTS,
	MAX_GALLERY_ITEMS,
	MAX_LABEL,
	MAX_LAYOUT_TEXT,
	MAX_MEDIA_DESCRIPTION,
	MAX_ROW_BUTTONS,
	MAX_SECTION_TEXTS,
} from "../limits";
import {
	obj,
	slotIdIn,
	slotOf,
	slotRow,
	str,
	type Design,
	type Emoji,
	type Inner,
	type LinkButton,
	type MediaJson,
	type Part,
	type TextJson,
} from "../design";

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
