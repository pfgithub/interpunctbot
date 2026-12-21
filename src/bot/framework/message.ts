// Message values: what commands, routes and elements return instead of sending.
//
// A legacy message (LegacyMessage) is text (markup.ts), embeds (embed.ts), uploads, a poll and rows
// of buttons. Buttons carry either a custom_id (routes, see routes.ts) or `on`: an
// element's message, encoded by the element when it renders (elements.ts).
//
// Discord refuses two components with the same custom_id in one message, and boards repeat
// buttons (inert cells, two buttons for one role), so each custom_id is sent with its
// position in the message, `#<index>#…`; dispatch strips that prefix (stripPosition)
// before looking anything up.

import {
	MAX_CONTENT,
	MAX_CUSTOM_ID,
	MAX_LABEL,
	MAX_MENU_ITEM_DESCRIPTION,
	MAX_MENU_ITEMS,
	MAX_ROW_BUTTONS,
	MAX_ROWS,
	MAX_SELECT_OPTION_TEXT,
	MAX_SELECT_OPTIONS,
	MAX_SELECT_PLACEHOLDER,
} from "./limits";
import * as d from "discord-api-types/v10";

import { wireEmbeds, type Embed } from "./embed";
import type { ModalItem } from "./modal";
import { Text } from "./markup";
import { textOf, type Plain, type PlainLike, type TextLike } from "./i18n";
import { markdownField, plainField } from "./wire-text";
import { optional } from "../../lib/optional";

type ButtonStyle = "primary" | "secondary" | "success" | "danger";
/** A plain message's components have custom_ids; an element's may carry its messages. */
export type Action<M> = [M] extends [never]
	? { customId: string }
	: { on: M } | { customId: string };

export type Button<M> = {
	type: "button";
	label?: PlainLike;
	/** a unicode emoji, a custom one as `<:name:id>`, or a custom one's bare id */
	emoji?: string;
	disabled?: boolean;
} & (
	| ({ style?: ButtonStyle } & Action<M>)
	/** a link; a catalog text in it (a reason in its query) keeps its tree */
	| { url: string | Plain }
	/** a premium button: Discord shows the SKU's name and price (no label or emoji) */
	| { skuId: string }
);

export type SelectOption = {
	/** at most 100 characters, as `value` and `description` */
	label: PlainLike;
	value: string;
	description?: PlainLike;
	emoji?: string;
	/** chosen when the menu is shown */
	default?: boolean;
};

type SelectCommon = {
	/** at most 150 characters */
	placeholder?: PlainLike;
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

/** An overflow menu's item: an action (`danger`: red, for one that can't be undone) or a link. */
export type MenuItem<M> = {
	/** at most 80 characters */
	label: PlainLike;
	/** at most 100 characters, under the label */
	description?: PlainLike;
	/** as a button's */
	emoji?: string;
	disabled?: boolean;
} & (({ danger?: boolean } & Action<M>) | { url: string | Plain });

/**
 * A ⋯ menu of actions, in a components v2 layout's row or as a section's accessory: 1 to 8
 * groups, each with an optional heading, and 8 items in all. Choosing an action item sends
 * its custom_id as a button press does.
 */
export type OverflowMenu<M> = {
	type: "overflowMenu";
	groups: { label?: PlainLike; items: MenuItem<M>[] }[];
};

type Component<M> = Button<M> | Select<M>;

/** A row of a message: up to five buttons, or one select menu alone. */
export type Row<M> = Button<M>[] | [Select<M>];

/** A row of a components v2 layout: up to five buttons and overflow menus, or one select menu alone. */
export type LayoutRow<M> = (Button<M> | OverflowMenu<M>)[] | [Select<M>];

/** A file uploaded with the message (multipart), shown as an attachment. */
export type Upload = {
	/** the file name; embeds and layouts show it as `attachment://<name>` */
	name: string;
	/** its bytes, or a text file's text (a catalog's keeps its tree for the string review) */
	data: Uint8Array | PlainLike;
	contentType?: string;
	/** alt text */
	description?: PlainLike;
	spoiler?: boolean;
};

/** A poll (not editable once sent). */
export type Poll = {
	/** at most 300 characters */
	question: PlainLike;
	/** up to 10; each text at most 55 characters, emoji unicode or `<:name:id>` */
	answers: { text: PlainLike; emoji?: string }[];
	/** how long it's open (Discord's default: 24) */
	hours?: number;
	multiselect?: boolean;
};

/**
 * A legacy message: text, embeds and up to five rows of buttons. `M` is what an element's
 * buttons carry. Only the fields that are set are sent: no `embeds` leaves an edited
 * message's embeds as they are, `embeds: []` removes them.
 */
export type LegacyMessage<M = never> = {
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
	 * a reply to this message of the same channel (Discord's message_reference): a plain
	 * message if the message is gone, or where the bot can't Read Message History
	 * (discord-facade.ts). Only for messages sent to a channel, not interaction answers.
	 */
	replyTo?: string;
	/** with `replyTo`: the reply notifies the replied message's author (replied_user) */
	replyPing?: boolean;
	/** a Layout (layout.ts) is not a LegacyMessage, though every LegacyMessage field is optional */
	layout?: never;
};

export function message(
	text: TextLike | undefined,
	rows?: Row<never>[],
): LegacyMessage {
	return { text: text === undefined ? undefined : textOf(text), rows };
}

/** Omit<T, K> for each member of a union T (Omit of a union merges its members). */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
	? Omit<T, K>
	: never;
/** A component's spec without its `type`, which the builder sets. */
export type WithoutType<T> = DistributiveOmit<T, "type">;

/**
 * A component: its spec with its `type`. The one cast for the builders below, whose
 * parameters check the spec: TypeScript can't see that a member of the union, its `type`
 * taken off and put back, is that member again.
 */
function ofType<C>(type: string, spec: object): C {
	return { type, ...spec } as unknown as C;
}

export function button<M = never>(spec: WithoutType<Button<M>>): Button<M> {
	return ofType("button", spec);
}

type SelectOf<M, T> = WithoutType<Extract<Select<M>, { type: T }>>;

/** A select menu of options. */
export function select<M = never>(spec: SelectOf<M, "select">): Select<M> {
	return ofType("select", spec);
}
export function userSelect<M = never>(
	spec: SelectOf<M, "userSelect">,
): Select<M> {
	return ofType("userSelect", spec);
}
export function roleSelect<M = never>(
	spec: SelectOf<M, "roleSelect">,
): Select<M> {
	return ofType("roleSelect", spec);
}
export function mentionableSelect<M = never>(
	spec: SelectOf<M, "mentionableSelect">,
): Select<M> {
	return ofType("mentionableSelect", spec);
}
export function channelSelect<M = never>(
	spec: SelectOf<M, "channelSelect">,
): Select<M> {
	return ofType("channelSelect", spec);
}

export function overflowMenu<M = never>(
	...groups: OverflowMenu<M>["groups"]
): OverflowMenu<M> {
	return { type: "overflowMenu", groups };
}

/**
 * A modal (modal.ts): labelled inputs and text. The text inputs' values, in order, are
 * appended to its message or route parts; everything is on ctx.input.
 */
export type Modal<M = never> = {
	title: PlainLike;
	items: ModalItem[];
} & Action<M>;

export function modal<M = never>(spec: Modal<M>): Modal<M> {
	return spec;
}

/** Replaces each `on` with the custom_id `encode` gives it. */
export function resolveActions<M>(
	msg: LegacyMessage<M>,
	encode: (on: M) => string,
): LegacyMessage {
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

export function checkCustomId(id: string): string {
	if (id.length > MAX_CUSTOM_ID)
		throw new Error(`custom_id longer than ${MAX_CUSTOM_ID}: ${id}`);
	return id;
}

function wireEmoji(emoji: string): d.APIMessageComponentEmoji | undefined {
	// Discord finds a custom emoji by its id alone (no unicode emoji is only digits)
	if (/^\d+$/.test(emoji)) return { id: emoji };
	// a bot emoji whose id isn't read yet (src/bot/framework/app-emojis.ts): no emoji
	if (/^:\w+:$/.test(emoji)) return undefined;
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
		...plainField("label", c.label, MAX_LABEL),
		emoji: c.emoji === undefined ? undefined : wireEmoji(c.emoji),
		disabled: c.disabled,
	};
	if ("url" in c)
		return {
			type: d.ComponentType.Button,
			style: d.ButtonStyle.Link,
			...(typeof c.url === "string"
				? { url: c.url }
				: plainField("url", c.url)),
			...common,
		};
	return {
		type: d.ComponentType.Button,
		style: STYLE[c.style ?? "secondary"],
		custom_id: positioned(index, c.customId),
		...common,
	};
}

/**
 * An overflow menu as Discord's JSON; `next` gives each action item its position in the
 * message, in order. Throws past Discord's limits.
 */
export function wireOverflowMenu(
	m: OverflowMenu<never>,
	next: () => number,
): d.APIOverflowMenuComponent {
	const items = m.groups.flatMap((g) => g.items).length;
	if (m.groups.length < 1 || m.groups.some((g) => g.items.length < 1))
		throw new Error("an overflow menu has groups of 1 or more items");
	if (items > MAX_MENU_ITEMS)
		throw new Error(`an overflow menu has at most ${MAX_MENU_ITEMS} items`);
	return {
		type: d.ComponentType.OverflowMenu,
		groups: m.groups.map((g) => ({
			...plainField("label", g.label, MAX_LABEL),
			components: g.items.map((c) => wireMenuItem(c, next)),
		})),
	};
}

function wireMenuItem(
	c: MenuItem<never>,
	next: () => number,
): d.APIMenuActionItemComponent {
	const common = {
		type: d.ComponentType.MenuActionItem as const,
		// a label can come from what a user typed, as a button's
		...plainField("label", c.label, MAX_LABEL),
		...plainField("description", c.description, MAX_MENU_ITEM_DESCRIPTION),
		...(c.emoji === undefined ? {} : optional("emoji", wireEmoji(c.emoji))),
		...optional("disabled", c.disabled),
	};
	if ("url" in c)
		return {
			...common,
			style: d.MenuActionItemStyle.Link,
			...(typeof c.url === "string"
				? { url: c.url }
				: plainField("url", c.url)),
		};
	return {
		...common,
		...(c.danger ? { style: d.MenuActionItemStyle.Danger } : {}),
		custom_id: positioned(next(), c.customId),
	};
}

/** A select menu's JSON, with the custom_id it's sent with (in a message: positioned). */
export function wireSelect(
	c: Select<never>,
	customId: string,
): d.APISelectMenuComponent {
	const placeholder = plainField("placeholder", c.placeholder);
	if ((placeholder.placeholder?.length ?? 0) > MAX_SELECT_PLACEHOLDER)
		throw new Error(
			`select placeholder longer than ${MAX_SELECT_PLACEHOLDER}`,
		);
	const common = {
		custom_id: checkCustomId(customId),
		...placeholder,
		...optional("min_values", c.min),
		...optional("max_values", c.max),
		...optional("disabled", c.disabled),
		...optional("required", c.required),
	};
	const ids = (type: d.SelectMenuDefaultValueType, list?: string[]) =>
		list && { default_values: list.map((id) => ({ id, type })) };
	const T = d.SelectMenuDefaultValueType;
	switch (c.type) {
		case "select":
			if (c.options.length > MAX_SELECT_OPTIONS)
				throw new Error(
					`more than ${MAX_SELECT_OPTIONS} select options`,
				);
			return {
				type: d.ComponentType.StringSelect,
				...common,
				options: c.options.map((o) => {
					const label = plainField("label", o.label);
					const description = plainField(
						"description",
						o.description,
					);
					for (const v of [
						label.label,
						o.value,
						description.description ?? "",
					])
						if (v.length > MAX_SELECT_OPTION_TEXT)
							throw new Error(
								`select option longer than ${MAX_SELECT_OPTION_TEXT}: ${v}`,
							);
					return {
						...label,
						value: o.value,
						...description,
						...optional(
							"emoji",
							o.emoji === undefined
								? undefined
								: wireEmoji(o.emoji),
						),
						...optional("default", o.default),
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
				...optional("channel_types", c.channelTypes),
			} as d.APIChannelSelectComponent;
	}
}

/** A message's JSON as Discord takes it. */
export type WireMessage = Required<
	Pick<d.RESTPostAPIChannelMessageJSONBody, "content" | "allowed_mentions">
> & {
	components: d.APIActionRowComponent<d.APIComponentInMessageActionRow>[];
} & Pick<
		d.RESTPostAPIChannelMessageJSONBody,
		"embeds" | "attachments" | "poll" | "flags" | "message_reference"
	>;

/** The file name an upload is sent with (Discord's convention for spoilers). */
function uploadName(f: Upload): string {
	return (f.spoiler ? "SPOILER_" : "") + f.name;
}

/**
 * The message as Discord's JSON (content, allowed_mentions, components, and embeds,
 * attachments, poll and flags when they are set). The files themselves go separately
 * (wireFiles).
 */
export function wireMessage(msg: LegacyMessage): WireMessage {
	const text = msg.text ?? new Text("");
	const rows = msg.rows ?? [];
	if (rows.length > MAX_ROWS)
		throw new Error(`more than ${MAX_ROWS} component rows`);
	rows.forEach(checkRow);
	let index = 0;
	const json: WireMessage = {
		// a reply is split before it gets here (text.ts, interactions/send.ts); this cuts what
		// can't be split, like an update of a message whose render quotes user text
		...markdownField("content", text, MAX_CONTENT),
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
	setReply(json, msg);
	return json;
}

/** Throws for a row Discord refuses: more than five components, or a select menu with others. */
export function checkRow(row: LayoutRow<unknown>): void {
	if (
		row.length > MAX_ROW_BUTTONS ||
		(row.length > 1 &&
			row.some((c) => c.type !== "button" && c.type !== "overflowMenu"))
	)
		// overflow menus count as buttons
		throw new Error("a row has up to 5 buttons, or one select menu");
}

/**
 * With `replyTo`, makes the JSON a reply to that message, which notifies its author with
 * `replyPing`. If the message is gone by then (deleted by its author, another bot or an
 * autodelete rule), Discord sends it as a plain message.
 */
export function setReply(
	json: Pick<WireMessage, "allowed_mentions" | "message_reference">,
	to: { replyTo?: string; replyPing?: boolean },
): void {
	if (!to.replyTo) return;
	json.message_reference = {
		message_id: to.replyTo,
		fail_if_not_exists: false,
	};
	if (to.replyPing) json.allowed_mentions.replied_user = true;
}

/** The uploads as the JSON's `attachments` (ids: their index among the files). */
export function wireAttachments(
	files: readonly Upload[],
): NonNullable<WireMessage["attachments"]> {
	return files.map((f, id) => ({
		id,
		filename: uploadName(f),
		...plainField("description", f.description),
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
		question: plainField("text", p.question),
		answers: p.answers.map((a) => {
			const emoji =
				a.emoji === undefined ? undefined : wireEmoji(a.emoji);
			return {
				poll_media: {
					...plainField("text", a.text),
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
		...optional("duration", p.hours),
		...optional("allow_multiselect", p.multiselect),
	};
}

/** A file to upload with a message, as @discordjs/rest takes it. */
export type WireFile = { name: string; data: Uint8Array; contentType?: string };

/** The message's uploads, in the order of its `attachments` (files[0], files[1], …). */
export function wireFiles(msg: { files?: readonly Upload[] }): WireFile[] {
	return (msg.files ?? []).map((f) => ({
		name: uploadName(f),
		...fileData(f.data),
		...optional("contentType", f.contentType),
	}));
}

/** A file's bytes; a text's tree beside them (`text`), as plainField keeps one. */
function fileData(data: Upload["data"]): { data: Uint8Array } {
	if (data instanceof Uint8Array) return { data };
	const { text, ...tree } = plainField("text", data);
	return { data: new TextEncoder().encode(text), ...tree };
}
