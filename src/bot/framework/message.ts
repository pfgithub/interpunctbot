// Message values: what commands, routes and elements return instead of sending.
//
// Text is markdown plus the pings it allows. Interpolated strings are escaped, so user text
// can't format or link anything; trusted markdown goes through raw(), and only mention()
// with `ping: true` lets Discord notify anyone. Buttons and selects carry either a
// custom_id (routes, see routes.ts) or `on`: an element's message, encoded by the element
// when it renders (elements.ts).

import * as d from "discord-api-types/v10";

/** Who a message may notify. */
type Pings = {
	readonly users: readonly string[];
	readonly roles: readonly string[];
	readonly everyone: boolean;
};
const NO_PINGS: Pings = { users: [], roles: [], everyone: false };

/** Markdown with the pings it allows. Make it with md`…`, raw() or mention(). */
export class Text {
	constructor(
		readonly markdown: string,
		readonly pings: Pings = NO_PINGS,
	) {}
}

/** Backslash-escapes what Discord would read as markdown, mentions or links. */
export function escapeMarkdown(text: string): string {
	return text
		.replace(/[\\*_~`|<[\]]/g, "\\$&")
		.replace(/^([#>+-]|\d+\.)/gm, "\\$1");
}

function mergePings(a: Pings, b: Pings): Pings {
	if (b === NO_PINGS) return a;
	if (a === NO_PINGS) return b;
	return {
		users: [...new Set([...a.users, ...b.users])],
		roles: [...new Set([...a.roles, ...b.roles])],
		everyone: a.everyone || b.everyone,
	};
}

/**
 * messages.ts safe(): the old router's escaping, for texts that must stay as they were
 * (role names in permission and argument errors).
 */
export function escapeLikeOldRouter(text: string): string {
	return text
		.replace(/(\*|_|`|~|\\|<|>|\[|\]"|'|\(|\)|:)/g, "\\$1")
		.replace(/everyone/g, "every\u200bone")
		.replace(/here/g, "he\u200bre");
}

/** A string is plain text (escaped); a Text is kept as it is. */
export function toText(value: string | Text): Text {
	return value instanceof Text ? value : new Text(escapeMarkdown(value));
}

/** md`Rolled ${n}, ${mention({ user: id, ping: false })}`: strings and numbers are escaped. */
export function md(
	strings: TemplateStringsArray,
	...values: (string | number | Text)[]
): Text {
	let markdown = strings[0];
	let pings = NO_PINGS;
	values.forEach((v, i) => {
		const t = toText(typeof v === "number" ? String(v) : v);
		markdown += t.markdown + strings[i + 1];
		pings = mergePings(pings, t.pings);
	});
	return new Text(markdown, pings);
}

/** Markdown from the code (never user text): not escaped, pings nobody. */
export function raw(markdown: string): Text {
	return new Text(markdown);
}

/** A user or role mention; it notifies them only with `ping: true`. */
export function mention(
	m: ({ user: string } | { role: string }) & { ping: boolean },
): Text {
	if ("user" in m)
		return new Text(
			`<@${m.user}>`,
			m.ping ? { ...NO_PINGS, users: [m.user] } : NO_PINGS,
		);
	return new Text(
		`<@&${m.role}>`,
		m.ping ? { ...NO_PINGS, roles: [m.role] } : NO_PINGS,
	);
}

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

export type SelectOption = {
	label: string;
	value: string;
	description?: string;
	default?: boolean;
};
/** A string select. The chosen values are appended to its message (elements) or custom_id parts (routes). */
export type Select<M> = {
	type: "select";
	options: SelectOption[];
	placeholder?: string;
	min?: number;
	max?: number;
	disabled?: boolean;
} & Action<M>;

type Component<M> = Button<M> | Select<M>;

/** A message: text and up to five rows of components. `M` is what an element's buttons carry. */
export type Msg<M = never> = {
	text?: Text;
	rows?: Component<M>[][];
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

export function select<M = never>(spec: WithoutType<Select<M>>): Select<M> {
	return { type: "select", ...spec } as unknown as Select<M>;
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
/** A modal. The submitted values, in field order, are appended like a select's. */
export type Modal<M = never> = {
	title: string;
	fields: ModalField[];
} & Action<M>;

export function modal<M = never>(spec: Modal<M>): Modal<M> {
	return spec;
}

/** Replaces each `on` with the custom_id `encode` gives it. */
export function resolveActions<M>(msg: Msg<M>, encode: (on: M) => string): Msg {
	const resolve = <C extends Component<M>>(c: C): Component<never> => {
		if (!("on" in c)) return c;
		const { on, ...rest } = c;
		return { ...rest, customId: encode(on) } as Component<never>;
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

function wireComponent(c: Component<never>): d.APIComponentInMessageActionRow {
	if (c.type === "select")
		return {
			type: d.ComponentType.StringSelect,
			custom_id: checkCustomId(c.customId),
			options: c.options,
			placeholder: c.placeholder,
			min_values: c.min,
			max_values: c.max,
			disabled: c.disabled,
		};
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
		custom_id: checkCustomId(c.customId),
		...common,
	};
}

/** The message as Discord's JSON (content, allowed_mentions, components). */
export function wireMessage(msg: Msg): {
	content: string;
	allowed_mentions: d.APIAllowedMentions;
	components: d.APIActionRowComponent<d.APIComponentInMessageActionRow>[];
} {
	const text = msg.text ?? new Text("");
	const rows = msg.rows ?? [];
	if (rows.length > 5) throw new Error("more than 5 component rows");
	const ids = rows
		.flat()
		.flatMap((c) => ("customId" in c ? [c.customId] : []));
	const duplicate = ids.find((id, i) => ids.indexOf(id) !== i);
	if (duplicate !== undefined)
		throw new Error("two components with the custom_id " + duplicate);
	return {
		content: text.markdown,
		allowed_mentions: {
			parse: text.pings.everyone ? [d.AllowedMentionsTypes.Everyone] : [],
			users: [...text.pings.users],
			roles: [...text.pings.roles],
		},
		components: rows.map((row) => ({
			type: d.ComponentType.ActionRow,
			components: row.map(wireComponent),
		})),
	};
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
