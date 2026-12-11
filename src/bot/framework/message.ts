// Message values: what commands, routes and elements return instead of sending.
//
// A legacy message (Msg) is text (markup.ts), embeds (embed.ts), uploads, a poll and rows
// of buttons. Buttons carry either a custom_id (routes, see routes.ts) or `on`: an
// element's message, encoded by the element when it renders (elements.ts).
//
// Discord refuses two components with the same custom_id in one message, and boards repeat
// buttons (inert cells, two buttons for one role), so each custom_id is sent with its
// position in the message, `#<index>#…`, as fixID() does for the old code; dispatch strips
// that prefix (stripPosition) before looking anything up.

import * as d from "discord-api-types/v10";

export {
	Text,
	escapeLikeOldRouter,
	escapeMarkdown,
	md,
	mention,
	raw,
	toText,
} from "./markup";
import { wireEmbeds, type Embed } from "./embed";
import { Text, toText } from "./markup";

type ButtonStyle = "primary" | "secondary" | "success" | "danger";
/** A plain message's components have custom_ids; an element's may carry its messages. */
type Action<M> = [M] extends [never]
	? { customId: string }
	: { on: M } | { customId: string };

export type Button<M> = {
	type: "button";
	label?: string;
	/** a unicode emoji or a custom one as `<:name:id>` */
	emoji?: string;
	disabled?: boolean;
} & (({ style?: ButtonStyle } & Action<M>) | { url: string });

type Component<M> = Button<M>;

/** A file uploaded with the message (multipart), shown as an attachment. */
export type Upload = {
	/** the file name; embeds and layouts show it as `attachment://<name>` */
	name: string;
	data: Uint8Array;
	contentType?: string;
	/** alt text */
	description?: string;
	spoiler?: boolean;
};

/** A poll (not editable once sent). */
export type Poll = {
	/** at most 300 characters */
	question: string;
	/** up to 10; each text at most 55 characters, emoji unicode or `<:name:id>` */
	answers: { text: string; emoji?: string }[];
	/** how long it's open (Discord's default: 24) */
	hours?: number;
	multiselect?: boolean;
};

/**
 * A legacy message: text, embeds and up to five rows of buttons. `M` is what an element's
 * buttons carry. Only the fields that are set are sent: no `embeds` leaves an edited
 * message's embeds as they are, `embeds: []` removes them.
 */
export type Msg<M = never> = {
	text?: Text;
	rows?: Component<M>[][];
	embeds?: readonly Embed[];
	files?: readonly Upload[];
	poll?: Poll;
	/** posted without notifying anyone (SUPPRESS_NOTIFICATIONS); pings are still shown */
	silent?: boolean;
};

export function message(
	text: string | Text | undefined,
	rows?: Component<never>[][],
): Msg {
	return { text: text === undefined ? undefined : toText(text), rows };
}

type WithoutType<T> = T extends unknown ? Omit<T, "type"> : never;

export function button<M = never>(spec: WithoutType<Button<M>>): Button<M> {
	return { type: "button", ...spec } as unknown as Button<M>;
}

type ModalField = {
	label: string;
	style?: "short" | "paragraph";
	value?: string;
	placeholder?: string;
	required?: boolean;
	minLength?: number;
	maxLength?: number;
};
/** A modal. The submitted values, in field order, are appended to its message or route parts. */
export type Modal<M = never> = {
	title: string;
	fields: ModalField[];
} & Action<M>;

export function modal<M = never>(spec: Modal<M>): Modal<M> {
	return spec;
}

/** Replaces each `on` with the custom_id `encode` gives it. */
export function resolveActions<M>(msg: Msg<M>, encode: (on: M) => string): Msg {
	const resolve = (c: Component<M>): Component<never> => {
		if (!("on" in c)) return c;
		const { on, ...rest } = c;
		return { ...rest, customId: encode(on) };
	};
	return { ...msg, rows: msg.rows?.map((row) => row.map(resolve)) };
}

export function resolveModalAction<M>(
	m: Modal<M>,
	encode: (on: M) => string,
): Modal {
	if (!("on" in m)) return m;
	const { on, ...rest } = m;
	return { ...rest, customId: encode(on) };
}

const MAX_CUSTOM_ID = 100;
function checkCustomId(id: string): string {
	if (id.length > MAX_CUSTOM_ID)
		throw new Error(`custom_id longer than ${MAX_CUSTOM_ID}: ${id}`);
	return id;
}

function wireEmoji(emoji: string): d.APIMessageComponentEmoji {
	const custom = /^<(a?):(\w+):(\d+)>$/.exec(emoji);
	if (!custom) return { name: emoji };
	return { id: custom[3], name: custom[2], animated: custom[1] === "a" };
}

const STYLE: {
	[key in ButtonStyle]: Exclude<
		d.ButtonStyle,
		d.ButtonStyle.Link | d.ButtonStyle.Premium
	>;
} = {
	primary: d.ButtonStyle.Primary,
	secondary: d.ButtonStyle.Secondary,
	success: d.ButtonStyle.Success,
	danger: d.ButtonStyle.Danger,
};

/** A custom_id as sent: with the component's position in the message. */
function positioned(index: number, id: string): string {
	return checkCustomId(`#${index.toString(36)}#${id}`);
}

/** A received custom_id without its position prefix (`#…#`, on every bot component). */
export function stripPosition(customId: string): string {
	return customId.replace(/^#.+?#/, "");
}

function wireComponent(
	c: Component<never>,
	index: number,
): d.APIComponentInMessageActionRow {
	const common = {
		label: c.label,
		emoji: c.emoji === undefined ? undefined : wireEmoji(c.emoji),
		disabled: c.disabled,
	};
	if ("url" in c)
		return {
			type: d.ComponentType.Button,
			style: d.ButtonStyle.Link,
			url: c.url,
			...common,
		};
	return {
		type: d.ComponentType.Button,
		style: STYLE[c.style ?? "secondary"],
		custom_id: positioned(index, c.customId),
		...common,
	};
}

/** A message's JSON as Discord takes it. */
export type WireMessage = {
	content: string;
	allowed_mentions: d.APIAllowedMentions;
	components: d.APIActionRowComponent<d.APIComponentInMessageActionRow>[];
	embeds?: d.APIEmbed[];
	attachments?: { id: number; filename: string; description?: string }[];
	poll?: d.RESTAPIPoll;
	flags?: number;
};

/** The file name an upload is sent with (Discord's convention for spoilers). */
function uploadName(f: Upload): string {
	return (f.spoiler ? "SPOILER_" : "") + f.name;
}

/**
 * The message as Discord's JSON (content, allowed_mentions, components, and embeds,
 * attachments, poll and flags when they are set). The files themselves go separately
 * (wireFiles).
 */
export function wireMessage(msg: Msg): WireMessage {
	const text = msg.text ?? new Text("");
	const rows = msg.rows ?? [];
	if (rows.length > 5) throw new Error("more than 5 component rows");
	let index = 0;
	const json: WireMessage = {
		content: text.markdown,
		allowed_mentions: wireMentions(text.pings),
		components: rows.map((row) => ({
			type: d.ComponentType.ActionRow,
			components: row.map((c) => wireComponent(c, index++)),
		})),
	};
	if (msg.embeds) json.embeds = wireEmbeds(msg.embeds);
	if (msg.files)
		json.attachments = msg.files.map((f, id) => ({
			id,
			filename: uploadName(f),
			...(f.description === undefined
				? {}
				: { description: f.description }),
		}));
	if (msg.poll) json.poll = wirePoll(msg.poll);
	if (msg.silent) json.flags = d.MessageFlags.SuppressNotifications;
	return json;
}

export function wireMentions(pings: Text["pings"]): d.APIAllowedMentions {
	return {
		parse: pings.everyone ? [d.AllowedMentionsTypes.Everyone] : [],
		users: [...pings.users],
		roles: [...pings.roles],
	};
}

function wirePoll(p: Poll): d.RESTAPIPoll {
	return {
		question: { text: p.question },
		answers: p.answers.map((a) => {
			const emoji =
				a.emoji === undefined ? undefined : wireEmoji(a.emoji);
			return {
				poll_media: {
					text: a.text,
					// Discord takes either the id or the name (the types want both)
					...(emoji && {
						emoji: (emoji.id
							? { id: emoji.id }
							: {
									name: emoji.name,
								}) as unknown as d.APIPartialEmoji,
					}),
				},
			};
		}),
		...(p.hours === undefined ? {} : { duration: p.hours }),
		...(p.multiselect === undefined
			? {}
			: { allow_multiselect: p.multiselect }),
	};
}

/** A file to upload with a message, as @discordjs/rest takes it. */
export type WireFile = { name: string; data: Uint8Array; contentType?: string };

/** The message's uploads, in the order of its `attachments` (files[0], files[1], …). */
export function wireFiles(msg: { files?: readonly Upload[] }): WireFile[] {
	return (msg.files ?? []).map((f) => ({
		name: uploadName(f),
		data: f.data,
		...(f.contentType === undefined ? {} : { contentType: f.contentType }),
	}));
}

export function wireModal(m: Modal): d.APIModalInteractionResponseCallbackData {
	return {
		custom_id: checkCustomId(m.customId),
		title: m.title,
		components: m.fields.map((f, i) => ({
			type: d.ComponentType.ActionRow,
			components: [
				{
					type: d.ComponentType.TextInput,
					custom_id: "f" + i,
					label: f.label,
					style:
						f.style === "paragraph"
							? d.TextInputStyle.Paragraph
							: d.TextInputStyle.Short,
					value: f.value,
					placeholder: f.placeholder,
					required: f.required,
					min_length: f.minLength,
					max_length: f.maxLength,
				},
			],
		})),
	};
}
