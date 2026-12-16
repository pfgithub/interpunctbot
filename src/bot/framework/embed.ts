// Embeds on legacy messages (LegacyMessage.embeds).
//
// Title, description and field texts are markdown: a string is escaped like markup`…`
// interpolation, a Text (markup`…`, raw()) is sent as it is. Footer text and author
// name are shown without markdown, so they are plain text, sent verbatim. Mentions in
// embeds never notify anyone (Discord ignores embeds for pings), so their Texts' pings
// are not added to the message's allowed_mentions.

import type * as d from "discord-api-types/v10";
import type { Text } from "./markup";
import { Plain, textOf, type PlainLike, type TextLike } from "./i18n";
import { optional } from "../../lib/optional";
import { markdownField, plainField } from "./wire-text";
import { EMBED_LIMITS, MAX_EMBEDS, MAX_EMBEDS_TEXT } from "./limits";

export type Embed = {
	readonly title?: Text;
	readonly description?: Text;
	readonly url?: string;
	/** ISO 8601 */
	readonly timestamp?: string;
	/** 0xRRGGBB */
	readonly color?: number;
	readonly footer?: { readonly text: PlainLike; readonly iconUrl?: string };
	/** an image URL (or `attachment://name` for an uploaded file) */
	readonly image?: string;
	readonly thumbnail?: string;
	readonly author?: {
		readonly name: PlainLike;
		readonly url?: string;
		readonly iconUrl?: string;
	};
	readonly fields?: readonly {
		readonly name: Text;
		readonly value: Text;
		readonly inline?: boolean;
	}[];
};

type Markdown = TextLike;

export type EmbedSpec = {
	title?: Markdown;
	description?: Markdown;
	url?: string;
	timestamp?: Date | string;
	color?: number;
	footer?: PlainLike | { text: PlainLike; iconUrl?: string };
	image?: string;
	thumbnail?: string;
	author?: PlainLike | { name: PlainLike; url?: string; iconUrl?: string };
	fields?: { name: Markdown; value: Markdown; inline?: boolean }[];
};

/** Whether `v` is a text itself, not an object holding one. */
const isPlain = (v: unknown): v is PlainLike =>
	v instanceof Plain || typeof v === "string";

export function embed(spec: EmbedSpec): Embed {
	const text = (v: Markdown | undefined) =>
		v === undefined ? undefined : textOf(v);
	return {
		title: text(spec.title),
		description: text(spec.description),
		url: spec.url,
		timestamp:
			spec.timestamp instanceof Date
				? spec.timestamp.toISOString()
				: spec.timestamp,
		color: spec.color,
		footer: isPlain(spec.footer) ? { text: spec.footer } : spec.footer,
		image: spec.image,
		thumbnail: spec.thumbnail,
		author: isPlain(spec.author) ? { name: spec.author } : spec.author,
		fields: spec.fields?.map((f) => ({
			name: textOf(f.name),
			value: textOf(f.value),
			inline: f.inline,
		})),
	};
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
		if ((e.fields?.length ?? 0) > EMBED_LIMITS.fields)
			throw new Error(`embed fields longer than ${EMBED_LIMITS.fields}`);
		// cut to the limits: an embed's text can quote what users wrote (a quote list's quotes)
		const json: d.APIEmbed = {
			...markdownField("title", e.title, EMBED_LIMITS.title),
			...markdownField(
				"description",
				e.description,
				EMBED_LIMITS.description,
			),
		};
		if (e.url !== undefined) json.url = e.url;
		if (e.timestamp !== undefined) json.timestamp = e.timestamp;
		if (e.color !== undefined) json.color = e.color;
		if (e.footer)
			json.footer = {
				...plainField("text", e.footer.text, EMBED_LIMITS.footer),
				...optional("icon_url", e.footer.iconUrl),
			};
		if (e.image !== undefined) json.image = { url: e.image };
		if (e.thumbnail !== undefined) json.thumbnail = { url: e.thumbnail };
		if (e.author)
			json.author = {
				...plainField("name", e.author.name, EMBED_LIMITS.author),
				...optional("url", e.author.url),
				...optional("icon_url", e.author.iconUrl),
			};
		if (e.fields)
			json.fields = e.fields.map((f) => ({
				...markdownField("name", f.name, EMBED_LIMITS["field name"]),
				...markdownField("value", f.value, EMBED_LIMITS["field value"]),
				...optional("inline", f.inline),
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
	if (total > MAX_EMBEDS_TEXT)
		throw new Error(
			`embeds longer than ${MAX_EMBEDS_TEXT} characters in all`,
		);
	return out;
}
