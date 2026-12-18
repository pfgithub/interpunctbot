// Components v2 messages (Discord's IS_COMPONENTS_V2): a message made only of blocks of
// text, sections, containers, media and rows of buttons or a select, instead of content,
// embeds and action rows.
//
// The texts are Text, as in legacy messages, and their pings go into allowed_mentions the
// same way. Buttons and selects carry custom_ids or element messages and get the same
// `#<index>#` position prefix, counted over the whole layout.
//
// A message sent with the flag keeps it: it can't become a legacy message again. A legacy
// message can become a layout when an edit clears its content and embeds, which every
// layout edit does (wireLayout's `edit`), so an element may start rendering a layout on
// a message it posted as a legacy one.

import {
	MAX_COMPONENTS,
	MAX_GALLERY_ITEMS,
	MAX_LAYOUT_TEXT,
	MAX_SECTION_TEXTS,
} from "./limits";
import * as d from "discord-api-types/v10";
import { concatText, markdownOf, mergePings, Text } from "./markup";
import { textOf, type PlainLike, type TextLike } from "./i18n";
import { markdownField, plainField } from "./wire-text";
import {
	checkRow,
	resolveAction,
	setReply,
	wireAttachments,
	wireComponent,
	wireMentions,
	type Button,
	type Row,
	type Upload,
	type WireMessage,
} from "./message";
import { optional } from "../../lib/optional";

/** An image or video by URL, or an upload as `attachment://<name>`. */
export type Media = {
	url: string;
	/** alt text, at most MAX_MEDIA_DESCRIPTION characters */
	description?: PlainLike;
	spoiler?: boolean;
};

export type Thumbnail = Media & { type: "thumbnail" };

/** What a container may hold: every block but another container. */
export type InnerBlock<M> =
	| { type: "text"; text: Text }
	/** 1–3 texts beside a button or a thumbnail */
	| {
			type: "section";
			texts: Text[];
			accessory: Button<M> | Thumbnail;
	  }
	/** 1–10 images or videos */
	| { type: "gallery"; items: Media[] }
	/** an uploaded file of this message, by name */
	| { type: "file"; name: string; spoiler?: boolean }
	| { type: "separator"; divider?: boolean; spacing?: "small" | "large" }
	| { type: "row"; row: Row<M> }
	/**
	 * a row of a posted message as Discord gave it, custom ids and all: what Edit message
	 * keeps of the bot's own rows (role buttons, a ticket's Close and rank menu)
	 */
	| { type: "kept"; json: unknown };

export type Block<M> =
	| InnerBlock<M>
	| {
			type: "container";
			/** the colour of the bar on its side, 0xRRGGBB */
			accent?: number;
			spoiler?: boolean;
			blocks: InnerBlock<M>[];
	  };

/** A components v2 message. `M` is what an element's buttons and selects carry. */
export type Layout<M = never> = {
	layout: Block<M>[];
	files?: readonly Upload[];
	/** posted without notifying anyone (SUPPRESS_NOTIFICATIONS) */
	silent?: boolean;
	/** as a LegacyMessage's: a reply to this message of the same channel (not for interaction answers) */
	replyTo?: string;
	/** with `replyTo`: the reply notifies the replied message's author */
	replyPing?: boolean;
	// a legacy message's fields, never in a layout: reading them from a View (`r.message.text`)
	// still type-checks, as undefined for a layout
	text?: never;
	rows?: never;
	embeds?: never;
	poll?: never;
};

export function layout<M = never>(
	blocks: Block<M>[],
	opts: { files?: Upload[]; silent?: boolean } = {},
): Layout<M> {
	return { layout: blocks, ...opts };
}

/** A block of markdown; a string is escaped. */
export function textBlock(text: TextLike): InnerBlock<never> {
	return { type: "text", text: textOf(text) };
}

export function section<M = never>(
	texts: TextLike | TextLike[],
	accessory: Button<M> | Thumbnail,
): InnerBlock<M> {
	const list = Array.isArray(texts) ? texts : [texts];
	return { type: "section", texts: list.map((t) => textOf(t)), accessory };
}

export function thumbnail(
	url: string,
	opts: { description?: PlainLike; spoiler?: boolean } = {},
): Thumbnail {
	return { type: "thumbnail", url, ...opts };
}

export function container<M = never>(
	opts: { accent?: number; spoiler?: boolean },
	blocks: InnerBlock<M>[],
): Block<M> {
	return { type: "container", ...opts, blocks };
}

export function gallery(items: (string | Media)[]): InnerBlock<never> {
	return {
		type: "gallery",
		items: items.map((m) => (typeof m === "string" ? { url: m } : m)),
	};
}

export function file(
	name: string,
	opts: { spoiler?: boolean } = {},
): InnerBlock<never> {
	return { type: "file", name, ...opts };
}

export function separator(
	opts: { divider?: boolean; spacing?: "small" | "large" } = {},
): InnerBlock<never> {
	return { type: "separator", ...opts };
}

export function row<M = never>(...components: Row<M>): InnerBlock<M> {
	return { type: "row", row: components };
}

/** Replaces each `on` with the custom_id `encode` gives it. */
export function resolveLayoutActions<M>(
	l: Layout<M>,
	encode: (on: M) => string,
): Layout {
	const inner = (b: InnerBlock<M>): InnerBlock<never> => {
		if (b.type === "row")
			return {
				...b,
				row: b.row.map((c) => resolveAction(c, encode)) as Row<never>,
			};
		if (b.type === "section" && b.accessory.type === "button")
			return {
				...b,
				accessory: resolveAction(b.accessory, encode) as Button<never>,
			};
		return b as InnerBlock<never>;
	};
	return {
		...l,
		layout: l.layout.map((b) =>
			b.type === "container"
				? { ...b, blocks: b.blocks.map(inner) }
				: inner(b),
		),
	};
}

/** Markdown that is a heading, subtext, list, quote or code block where a line starts with it. */
const BLOCK_START = /^(#{1,3} |-# |[-*] |\d+\. |>|```)/;

/**
 * The layout with `prefix` before its first text: in the leading text block, or in a new
 * one when the layout doesn't start with text. Text command replies and reply tones use it.
 */
export function prefixLayout(l: Layout, prefix: Text): Layout {
	const [first, ...rest] = l.layout;
	// a heading, list or quote only shows as one at the start of a line: the prefix goes
	// in a text of its own above it
	if (first?.type === "text" && !BLOCK_START.test(markdownOf(first.text)))
		return {
			...l,
			layout: [
				{
					type: "text",
					text: concatText(prefix, first.text),
				},
				...rest,
			],
		};
	return { ...l, layout: [{ type: "text", text: prefix }, ...l.layout] };
}

export type WireLayout = Omit<
	WireMessage,
	"content" | "components" | "embeds"
> & {
	components: d.APIMessageTopLevelComponent[];
	flags: number;
};
/** A layout for an edit: also clears the content and embeds, so a legacy message becomes a layout. */
export type WireLayoutEdit = WireLayout & { content: null; embeds: [] };

/**
 * Whether the layout is within Discord's limits (wireLayout would send it). An element's
 * layout counts as it will be sent: its buttons' and selects' custom_ids are short and
 * count toward none of the limits checked.
 */
export function fitsLimits<M>(l: Layout<M>): boolean {
	try {
		wireLayout(resolveLayoutActions(l, () => "x"));
		return true;
	} catch {
		return false;
	}
}

/**
 * The layout as Discord's JSON, with IS_COMPONENTS_V2. `edit`: for an edit of a message
 * that may be a legacy one: also clears its content and embeds, which Discord requires
 * when the flag is set on an existing message. Throws past Discord's limits.
 */
export function wireLayout(l: Layout): WireLayout;
export function wireLayout(
	l: Layout,
	opts: { edit?: boolean },
): WireLayout | WireLayoutEdit;
export function wireLayout(
	l: Layout,
	opts: { edit?: boolean } = {},
): WireLayout | WireLayoutEdit {
	const w = new LayoutWriter();
	const components = l.layout.map((b) => w.top(b));
	if (w.count > MAX_COMPONENTS)
		throw new Error(`more than ${MAX_COMPONENTS} components in a layout`);
	if (w.textLength > MAX_LAYOUT_TEXT)
		throw new Error(
			`layout text longer than ${MAX_LAYOUT_TEXT} characters`,
		);
	const json: WireLayout = {
		components,
		allowed_mentions: wireMentions(w.pings),
		flags:
			d.MessageFlags.IsComponentsV2 |
			(l.silent ? d.MessageFlags.SuppressNotifications : 0),
	};
	if (l.files) json.attachments = wireAttachments(l.files);
	setReply(json, l);
	return opts.edit ? { content: null, embeds: [], ...json } : json;
}

/**
 * Writes a layout's blocks as Discord's components, numbering the interactive ones (for
 * their custom_ids' positions) and counting the components, the text and its pings.
 */
class LayoutWriter {
	private index = 0;
	count = 0;
	textLength = 0;
	/** whom the texts so far may ping (none yet) */
	pings = new Text("").pings;

	private text(t: Text): d.APITextDisplayComponent {
		this.count++;
		const content = markdownField("content", t);
		this.textLength += content.content.length;
		this.pings = mergePings(this.pings, t.pings);
		return { type: d.ComponentType.TextDisplay, ...content };
	}

	private media(m: Media): d.APIMediaGalleryItem {
		return {
			media: { url: m.url },
			...plainField("description", m.description),
			...optional("spoiler", m.spoiler),
		};
	}

	private section(
		b: Extract<InnerBlock<never>, { type: "section" }>,
	): d.APISectionComponent {
		if (b.texts.length < 1 || b.texts.length > MAX_SECTION_TEXTS)
			throw new Error(`a section has 1 to ${MAX_SECTION_TEXTS} texts`);
		this.count += 2; // the section and its accessory
		const components = b.texts.map((t) => this.text(t));
		const accessory: d.APISectionAccessoryComponent =
			b.accessory.type === "thumbnail"
				? {
						type: d.ComponentType.Thumbnail,
						...this.media(b.accessory),
					}
				: (wireComponent(
						b.accessory,
						this.index++,
					) as d.APIButtonComponent);
		return { type: d.ComponentType.Section, components, accessory };
	}

	private row(
		b: Extract<InnerBlock<never>, { type: "row" }>,
	): d.APIComponentInContainer {
		checkRow(b.row);
		this.count += 1 + b.row.length;
		return {
			type: d.ComponentType.ActionRow,
			components: b.row.map((c) => wireComponent(c, this.index++)),
		};
	}

	/** A block that can be in a container. */
	private inner(b: InnerBlock<never>): d.APIComponentInContainer {
		switch (b.type) {
			case "text":
				return this.text(b.text);
			case "section":
				return this.section(b);
			case "gallery":
				if (b.items.length < 1 || b.items.length > MAX_GALLERY_ITEMS)
					throw new Error(
						`a gallery has 1 to ${MAX_GALLERY_ITEMS} items`,
					);
				this.count++;
				return {
					type: d.ComponentType.MediaGallery,
					items: b.items.map((m) => this.media(m)),
				};
			case "file":
				this.count++;
				return {
					type: d.ComponentType.File,
					file: { url: "attachment://" + b.name },
					...optional("spoiler", b.spoiler),
				};
			case "separator":
				this.count++;
				return {
					type: d.ComponentType.Separator,
					...optional("divider", b.divider),
					...(b.spacing === undefined
						? {}
						: {
								spacing:
									b.spacing === "large"
										? d.SeparatorSpacingSize.Large
										: d.SeparatorSpacingSize.Small,
							}),
				};
			case "row":
				return this.row(b);
			case "kept": {
				const json =
					b.json as d.APIActionRowComponent<d.APIComponentInMessageActionRow>;
				this.count += 1 + (json.components?.length ?? 0);
				return json;
			}
		}
	}

	/** A top-level block: a container of blocks, or a block. */
	top(b: Block<never>): d.APIMessageTopLevelComponent {
		if (b.type !== "container") return this.inner(b);
		this.count++;
		return {
			type: d.ComponentType.Container,
			components: b.blocks.map((x) => this.inner(x)),
			...optional("accent_color", b.accent),
			...optional("spoiler", b.spoiler),
		};
	}
}

/** A panel's accent colour by its state (layout containers' `accent`). */
export const ACCENT = {
	/** something needs fixing before it works */
	warning: 0xc46800,
	/** turned on and working */
	on: 0x23a55a,
	/** turned off */
	off: 0x80848e,
	/** what can't be undone: a confirmation's question (Discord's red; the words say it too, rule 5) */
	danger: 0xda373c,
} as const;
