// Message values: what commands, routes and elements return instead of sending.
//
// A legacy message (Msg) is text (markup.ts), embeds (embed.ts), uploads, a poll and rows
// of buttons. Buttons carry either a custom_id (routes, see routes.ts) or `on`: an
// element's message, encoded by the element when it renders (elements.ts).
//
// Discord refuses two components with the same custom_id in one message, and boards repeat
// buttons (inert cells, two buttons for one role), so each custom_id is sent with its
// position in the message, `#<index>#…`; dispatch strips that prefix (stripPosition)
// before looking anything up.

import * as d from "discord-api-types/v10";

export {
	Text,
	escapeNoPings,
	escapeMarkdown,
	md,
	mention,
	slashMention,
	raw,
	toText,
} from "./markup";
import { wireEmbeds, type Embed } from "./embed";
import type { ModalItem } from "./modal";
import { Text, toText } from "./markup";
import { truncate } from "../../lib/text";

type ButtonStyle = "primary" | "secondary" | "success" | "danger";
/** A plain message's components have custom_ids; an element's may carry its messages. */
type Action<M> = [M] extends [never]
	? { customId: string }
	: { on: M } | { customId: string };

export type Button<M> = {
	type: "button";
	label?: string;
	/** a unicode emoji, a custom one as `<:name:id>`, or a custom one's bare id */
	emoji?: string;
	disabled?: boolean;
} & (
	| ({ style?: ButtonStyle } & Action<M>)
	| { url: string }
	/** a premium button: Discord shows the SKU's name and price (no label or emoji) */
	| { skuId: string }
);

export type SelectOption = {
	/** at most 100 characters, as `value` and `description` */
	label: string;
	value: string;
	description?: string;
	emoji?: string;
	/** chosen when the menu is shown */
	default?: boolean;
};

type SelectCommon = {
	/** at most 150 characters */
	placeholder?: string;
	/** how many may be chosen (Discord's default: 1 and 1; at most 25) */
	min?: number;
	max?: number;
	/** messages only: modals have no disabled components */
	disabled?: boolean;
	/** modals only: whether it must be filled in (Discord's default: true) */
	required?: boolean;
};

/**
 * A select menu. When something is chosen its values (option values, or ids) are
 * appended to the custom_id's parts, as a modal's fields are, and are on `ctx.input`
 * with what Discord resolved them to.
 */
export type Select<M> = SelectCommon &
	Action<M> &
	(
		| { type: "select"; options: SelectOption[] }
		/** `defaults`: user ids chosen when shown, as for the role and channel menus */
		| { type: "userSelect"; defaults?: string[] }
		| { type: "roleSelect"; defaults?: string[] }
		| {
				type: "mentionableSelect";
				defaults?: ({ user: string } | { role: string })[];
		  }
		| {
				type: "channelSelect";
				defaults?: string[];
				channelTypes?: d.ChannelType[];
		  }
	);

type Component<M> = Button<M> | Select<M>;

/** A row of a message: up to five buttons, or one select menu alone. */
export type Row<M> = Button<M>[] | [Select<M>];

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
	rows?: Row<M>[];
	embeds?: readonly Embed[];
	files?: readonly Upload[];
	poll?: Poll;
	/** posted without notifying anyone (SUPPRESS_NOTIFICATIONS); pings are still shown */
	silent?: boolean;
	/** links in the text get no previews (SUPPRESS_EMBEDS) */
	suppressEmbeds?: boolean;
	/**
	 * a reply to this message of the same channel (Discord's message_reference; it fails if
	 * the message is gone). Only for messages sent to a channel, not interaction answers.
	 */
	replyTo?: string;
	/** with `replyTo`: the reply notifies the replied message's author (replied_user) */
	replyPing?: boolean;
	/** a Layout (layout.ts) is not a Msg, though every Msg field is optional */
	layout?: never;
};

export function message(
	text: string | Text | undefined,
	rows?: Row<never>[],
): Msg {
	return { text: text === undefined ? undefined : toText(text), rows };
}

type WithoutType<T> = T extends unknown ? Omit<T, "type"> : never;

export function button<M = never>(spec: WithoutType<Button<M>>): Button<M> {
	return { type: "button", ...spec } as unknown as Button<M>;
}

type SelectOf<M, T> = WithoutType<Extract<Select<M>, { type: T }>>;

/** A select menu of options. */
export function select<M = never>(spec: SelectOf<M, "select">): Select<M> {
	return { type: "select", ...spec } as unknown as Select<M>;
}

export function userSelect<M = never>(
	spec: SelectOf<M, "userSelect">,
): Select<M> {
	return { type: "userSelect", ...spec } as unknown as Select<M>;
}

export function roleSelect<M = never>(
	spec: SelectOf<M, "roleSelect">,
): Select<M> {
	return { type: "roleSelect", ...spec } as unknown as Select<M>;
}

export function mentionableSelect<M = never>(
	spec: SelectOf<M, "mentionableSelect">,
): Select<M> {
	return { type: "mentionableSelect", ...spec } as unknown as Select<M>;
}

export function channelSelect<M = never>(
	spec: SelectOf<M, "channelSelect">,
): Select<M> {
	return { type: "channelSelect", ...spec } as unknown as Select<M>;
}

type ModalField = {
	label: string;
	/** the text input's custom_id (default `f<index>`); submits are read in field order */
	key?: string;
	style?: "short" | "paragraph";
	value?: string;
	placeholder?: string;
	required?: boolean;
	minLength?: number;
	maxLength?: number;
};
/**
 * A modal: the legacy kind with `fields` (action rows of text inputs: the submitted values,
 * in field order, are appended to its message or route parts), or with `items`
 * (modal.ts: labelled inputs and text; text inputs are appended the same way, everything
 * is on ctx.input).
 */
export type Modal<M = never> = {
	title: string;
	/**
	 * default true: when the submit is answered with an error or a warning and changes
	 * nothing, what was typed is kept and the answer gets a "Keep editing" button that
	 * opens the form again with it (elements.ts). False for a form that keeps its own
	 * unfinished work, or has nothing worth keeping.
	 */
	keepDraft?: boolean;
} & (
	| { fields: ModalField[]; items?: never }
	| { items: ModalItem[]; fields?: never }
) &
	Action<M>;

export function modal<M = never>(spec: Modal<M>): Modal<M> {
	return spec;
}

/** Replaces each `on` with the custom_id `encode` gives it. */
export function resolveActions<M>(msg: Msg<M>, encode: (on: M) => string): Msg {
	return {
		...msg,
		rows: msg.rows?.map(
			(row) => row.map((c) => resolveAction(c, encode)) as Row<never>,
		),
	};
}

/** The component with its `on` replaced by the custom_id `encode` gives it. */
export function resolveAction<M, C extends Component<M>>(
	c: C,
	encode: (on: M) => string,
): Component<never> {
	if (!("on" in c)) return c;
	const { on, ...rest } = c;
	return { ...rest, customId: encode(on) } as Component<never>;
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
const MAX_LABEL = 80;
const MAX_CONTENT = 2000;
export function checkCustomId(id: string): string {
	if (id.length > MAX_CUSTOM_ID)
		throw new Error(`custom_id longer than ${MAX_CUSTOM_ID}: ${id}`);
	return id;
}

function wireEmoji(emoji: string): d.APIMessageComponentEmoji {
	// Discord finds a custom emoji by its id alone (no unicode emoji is only digits)
	if (/^\d+$/.test(emoji)) return { id: emoji };
	// the id is passed on as it is (Discord's are digits; a test button sends a bad one)
	const custom = /^<(a?):(\w+):(\w+)>$/.exec(emoji);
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

/** A button or select as Discord's JSON; `index`: its position in the message. */
export function wireComponent(
	c: Component<never>,
	index: number,
): d.APIComponentInMessageActionRow {
	if (c.type !== "button")
		return wireSelect(c, positioned(index, c.customId));
	if ("skuId" in c)
		return {
			type: d.ComponentType.Button,
			style: d.ButtonStyle.Premium,
			sku_id: c.skuId,
			disabled: c.disabled,
		};
	const common = {
		// a label can come from what a user typed (a ticket or role button)
		label: c.label === undefined ? undefined : truncate(c.label, MAX_LABEL),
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

const SELECT_LIMITS = { options: 25, placeholder: 150, option: 100 };

/** A select menu's JSON, with the custom_id it's sent with (in a message: positioned). */
export function wireSelect(
	c: Select<never>,
	customId: string,
): d.APISelectMenuComponent {
	if ((c.placeholder?.length ?? 0) > SELECT_LIMITS.placeholder)
		throw new Error(
			`select placeholder longer than ${SELECT_LIMITS.placeholder}`,
		);
	const common = {
		custom_id: checkCustomId(customId),
		...(c.placeholder === undefined ? {} : { placeholder: c.placeholder }),
		...(c.min === undefined ? {} : { min_values: c.min }),
		...(c.max === undefined ? {} : { max_values: c.max }),
		...(c.disabled === undefined ? {} : { disabled: c.disabled }),
		...(c.required === undefined ? {} : { required: c.required }),
	};
	const ids = (type: d.SelectMenuDefaultValueType, list?: string[]) =>
		list && { default_values: list.map((id) => ({ id, type })) };
	const T = d.SelectMenuDefaultValueType;
	switch (c.type) {
		case "select":
			if (c.options.length > SELECT_LIMITS.options)
				throw new Error(
					`more than ${SELECT_LIMITS.options} select options`,
				);
			return {
				type: d.ComponentType.StringSelect,
				...common,
				options: c.options.map((o) => {
					for (const v of [o.label, o.value, o.description ?? ""])
						if (v.length > SELECT_LIMITS.option)
							throw new Error(
								`select option longer than ${SELECT_LIMITS.option}: ${v}`,
							);
					return {
						label: o.label,
						value: o.value,
						...(o.description === undefined
							? {}
							: { description: o.description }),
						...(o.emoji === undefined
							? {}
							: { emoji: wireEmoji(o.emoji) }),
						...(o.default === undefined
							? {}
							: { default: o.default }),
					};
				}),
			};
		case "userSelect":
			return {
				type: d.ComponentType.UserSelect,
				...common,
				...ids(T.User, c.defaults),
			} as d.APIUserSelectComponent;
		case "roleSelect":
			return {
				type: d.ComponentType.RoleSelect,
				...common,
				...ids(T.Role, c.defaults),
			} as d.APIRoleSelectComponent;
		case "mentionableSelect":
			return {
				type: d.ComponentType.MentionableSelect,
				...common,
				...(c.defaults && {
					default_values: c.defaults.map((v) =>
						"user" in v
							? { id: v.user, type: T.User }
							: { id: v.role, type: T.Role },
					),
				}),
			};
		case "channelSelect":
			return {
				type: d.ComponentType.ChannelSelect,
				...common,
				...ids(T.Channel, c.defaults),
				...(c.channelTypes === undefined
					? {}
					: { channel_types: c.channelTypes }),
			} as d.APIChannelSelectComponent;
	}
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
	message_reference?: { message_id: string; fail_if_not_exists: boolean };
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
	for (const row of rows)
		if (
			row.length > 5 ||
			(row.length > 1 && row.some((c) => c.type !== "button"))
		)
			throw new Error("a row has up to 5 buttons, or one select menu");
	let index = 0;
	const json: WireMessage = {
		// a reply is split before it gets here (text.ts, interactions.ts); this cuts what
		// can't be split, like an update of a message whose render quotes user text
		content: truncate(text.markdown, MAX_CONTENT),
		allowed_mentions: wireMentions(text.pings),
		components: rows.map((row) => ({
			type: d.ComponentType.ActionRow,
			components: row.map((c) => wireComponent(c, index++)),
		})),
	};
	if (msg.embeds) json.embeds = wireEmbeds(msg.embeds);
	if (msg.files) json.attachments = wireAttachments(msg.files);
	if (msg.poll) json.poll = wirePoll(msg.poll);
	const flags =
		(msg.silent ? d.MessageFlags.SuppressNotifications : 0) |
		(msg.suppressEmbeds ? d.MessageFlags.SuppressEmbeds : 0);
	if (flags) json.flags = flags;
	if (msg.replyTo) {
		json.message_reference = {
			message_id: msg.replyTo,
			fail_if_not_exists: true,
		};
		if (msg.replyPing) json.allowed_mentions.replied_user = true;
	}
	return json;
}

/** The uploads as the JSON's `attachments` (ids: their index among the files). */
export function wireAttachments(
	files: readonly Upload[],
): NonNullable<WireMessage["attachments"]> {
	return files.map((f, id) => ({
		id,
		filename: uploadName(f),
		...(f.description === undefined ? {} : { description: f.description }),
	}));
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

/** An old modal (`fields`) as Discord's JSON; modal.ts wireAnyModal sends both kinds. */
export function wireModal(m: Modal): d.APIModalInteractionResponseCallbackData {
	return {
		custom_id: checkCustomId(m.customId),
		title: m.title,
		components: (m.fields ?? []).map((f, i) => ({
			type: d.ComponentType.ActionRow,
			components: [
				{
					type: d.ComponentType.TextInput,
					custom_id: checkCustomId(f.key ?? "f" + i),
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
