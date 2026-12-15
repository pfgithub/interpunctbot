// Embeds on legacy messages (Msg.embeds).
//
// Title, description and field texts are markdown: a string is escaped like markup`…`
// interpolation, a Text (markup`…`, raw()) is sent as it is. Footer text and author
// name are shown without markdown, so they are plain strings, sent verbatim. Mentions in
// embeds never notify anyone (Discord ignores embeds for pings), so their Texts' pings
// are not added to the message's allowed_mentions.

import type * as d from "discord-api-types/v10";
import { Text, toText } from "./markup";
import { truncate } from "../../lib/text";

export type Embed = {
	readonly title?: Text;
	readonly description?: Text;
	readonly url?: string;
	/** ISO 8601 */
	readonly timestamp?: string;
	/** 0xRRGGBB */
	readonly color?: number;
	readonly footer?: { readonly text: string; readonly iconUrl?: string };
	/** an image URL (or `attachment://name` for an uploaded file) */
	readonly image?: string;
	readonly thumbnail?: string;
	readonly author?: {
		readonly name: string;
		readonly url?: string;
		readonly iconUrl?: string;
	};
	readonly fields?: readonly {
		readonly name: Text;
		readonly value: Text;
		readonly inline?: boolean;
	}[];
};

type Markdown = string | Text;

export type EmbedSpec = {
	title?: Markdown;
	description?: Markdown;
	url?: string;
	timestamp?: Date | string;
	color?: number;
	footer?: string | { text: string; iconUrl?: string };
	image?: string;
	thumbnail?: string;
	author?: string | { name: string; url?: string; iconUrl?: string };
	fields?: { name: Markdown; value: Markdown; inline?: boolean }[];
};

export function embed(spec: EmbedSpec): Embed {
	const text = (v: Markdown | undefined) =>
		v === undefined ? undefined : toText(v);
	return {
		title: text(spec.title),
		description: text(spec.description),
		url: spec.url,
		timestamp:
			spec.timestamp instanceof Date
				? spec.timestamp.toISOString()
				: spec.timestamp,
		color: spec.color,
		footer:
			typeof spec.footer === "string"
				? { text: spec.footer }
				: spec.footer,
		image: spec.image,
		thumbnail: spec.thumbnail,
		author:
			typeof spec.author === "string"
				? { name: spec.author }
				: spec.author,
		fields: spec.fields?.map((f) => ({
			name: toText(f.name),
			value: toText(f.value),
			inline: f.inline,
		})),
	};
}

// Discord's limits (resources/message.mdx, embed limits)
const MAX_EMBEDS = 10;
const MAX_TOTAL = 6000;
const LIMITS = {
	title: 256,
	description: 4096,
	fields: 25,
	"field name": 256,
	"field value": 1024,
	footer: 2048,
	author: 256,
};

/** Cut to the limit: an embed's text can quote what users wrote (a quote list's quotes). */
function cut(what: keyof typeof LIMITS, text: string): string {
	return truncate(text, LIMITS[what]);
}

/**
 * Discord's JSON for the embeds, with only the fields that are set. Texts longer than
 * Discord takes are cut (ending in "…"); more embeds or fields than it takes, or more
 * than 6000 characters in all, throw.
 */
export function wireEmbeds(embeds: readonly Embed[]): d.APIEmbed[] {
	if (embeds.length > MAX_EMBEDS)
		throw new Error(`more than ${MAX_EMBEDS} embeds`);
	let total = 0;
	const out = embeds.map((e): d.APIEmbed => {
		if ((e.fields?.length ?? 0) > LIMITS.fields)
			throw new Error(`embed fields longer than ${LIMITS.fields}`);
		const json: d.APIEmbed = {};
		if (e.title) json.title = cut("title", e.title.markdown);
		if (e.description)
			json.description = cut("description", e.description.markdown);
		if (e.url !== undefined) json.url = e.url;
		if (e.timestamp !== undefined) json.timestamp = e.timestamp;
		if (e.color !== undefined) json.color = e.color;
		if (e.footer)
			json.footer = {
				text: cut("footer", e.footer.text),
				...(e.footer.iconUrl === undefined
					? {}
					: { icon_url: e.footer.iconUrl }),
			};
		if (e.image !== undefined) json.image = { url: e.image };
		if (e.thumbnail !== undefined) json.thumbnail = { url: e.thumbnail };
		if (e.author)
			json.author = {
				name: cut("author", e.author.name),
				...(e.author.url === undefined ? {} : { url: e.author.url }),
				...(e.author.iconUrl === undefined
					? {}
					: { icon_url: e.author.iconUrl }),
			};
		if (e.fields)
			json.fields = e.fields.map((f) => ({
				name: cut("field name", f.name.markdown),
				value: cut("field value", f.value.markdown),
				...(f.inline === undefined ? {} : { inline: f.inline }),
			}));
		total +=
			(json.title?.length ?? 0) +
			(json.description?.length ?? 0) +
			(json.footer?.text.length ?? 0) +
			(json.author?.name.length ?? 0);
		for (const f of json.fields ?? [])
			total += f.name.length + f.value.length;
		return json;
	});
	if (total > MAX_TOTAL)
		throw new Error(`embeds longer than ${MAX_TOTAL} characters in all`);
	return out;
}
