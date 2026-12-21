// What the demo shows of a message, and its text. Plain functions without node or DOM
// imports: the flow runner (node) and the demo UI (the browser, demo/ui/) both use them.
// The browser loads this file as it is (types stripped, no bundling), so Discord's numbers
// are written here rather than imported from discord-api-types.

/** The bot's name as the demo draws it where no bot user is at hand (the editor, dialogs). */
export const BOT_NAME = "inter·punct";

/** A component as Discord sends it (only the fields the demo reads). */
export type Component = {
	type: number;
	id?: number;
	custom_id?: string;
	label?: string;
	style?: number;
	url?: string;
	disabled?: boolean;
	emoji?: { id?: string | null; name?: string | null; animated?: boolean };
	placeholder?: string;
	min_values?: number;
	max_values?: number;
	options?: {
		label: string;
		value: string;
		description?: string;
		emoji?: Component["emoji"];
		default?: boolean;
	}[];
	default_values?: { id: string; type: string }[];
	channel_types?: number[];
	components?: Component[];
	component?: Component;
	accessory?: Component;
	content?: string;
	description?: string;
	media?: { url: string };
	/** a gallery's images, or a collapsible's parts */
	items?: ComponentItem[];
	/** an overflow menu's groups of action items */
	groups?: { label?: string; components: Component[] }[];
	file?: { url: string };
	spacing?: number;
	divider?: boolean;
	accent_color?: number | null;
	spoiler?: boolean;
	value?: string | boolean;
	/** a checkbox's, or a color picker's color (0xRRGGBB) */
	default?: boolean | number;
	required?: boolean;
	min_length?: number;
	max_length?: number;
	file_types?: string[];
};

/** A media gallery's image (`media`), or a collapsible's part (`label` and `components`). */
type ComponentItem = {
	media?: { url: string };
	description?: string;
	spoiler?: boolean;
	label?: string;
	expanded?: boolean;
	components?: Component[];
};

export type Embed = {
	title?: string;
	description?: string;
	url?: string;
	color?: number;
	fields?: { name: string; value: string; inline?: boolean }[];
	footer?: { text: string };
	author?: { name: string };
	image?: { url: string };
	thumbnail?: { url: string };
	timestamp?: string;
};

export type Poll = {
	question: { text?: string };
	answers: {
		answer_id?: number;
		poll_media: { text?: string; emoji?: Component["emoji"] };
	}[];
	allow_multiselect?: boolean;
	duration?: number;
};

export type ViewMessage = {
	id: string;
	channelId: string;
	author: { id: string; name: string; bot: boolean };
	content: string;
	embeds: Embed[];
	components: Component[];
	attachments: {
		id: string;
		filename: string;
		url: string;
		size?: number;
		/** a text file's text, which Discord shows a preview of (the string review records it) */
		text?: string;
	}[];
	poll?: Poll;
	flags: number;
	reactions: { emoji: string; count: number; users: string[] }[];
	edited: boolean;
	/** only this user sees it */
	ephemeralFor?: string;
	/** "member used /ticket" */
	interaction?: { user: string; name?: string };
	/** the user ids it pings (allowed_mentions applied); `everyone`: @everyone or @here */
	pings: { users: string[]; everyone: boolean };
	/** the message this one replies to (type 19); `deleted` when it is gone */
	reply?:
		| { author: string; bot: boolean; content: string; ping: boolean }
		| { deleted: true };
	timestamp: string;
	type: number;
};

export const FLAG = {
	EPHEMERAL: 1 << 6,
	LOADING: 1 << 7,
	SUPPRESS_NOTIFICATIONS: 1 << 12,
	V2: 1 << 15,
} as const;

export const COMPONENT = {
	ROW: 1,
	BUTTON: 2,
	STRING_SELECT: 3,
	TEXT_INPUT: 4,
	USER_SELECT: 5,
	ROLE_SELECT: 6,
	MENTIONABLE_SELECT: 7,
	CHANNEL_SELECT: 8,
	SECTION: 9,
	TEXT_DISPLAY: 10,
	THUMBNAIL: 11,
	MEDIA_GALLERY: 12,
	FILE: 13,
	SEPARATOR: 14,
	CONTAINER: 17,
	LABEL: 18,
	FILE_UPLOAD: 19,
	RADIO_GROUP: 21,
	CHECKBOX_GROUP: 22,
	CHECKBOX: 23,
	COLLAPSIBLE: 24,
	OVERFLOW_MENU: 25,
	MENU_ACTION_ITEM: 26,
	COLOR_PICKER: 28,
} as const;

/** An overflow menu item's style by its number, as a word. */
export const MENU_ITEM_STYLE: Readonly<Record<number, string>> = {
	1: "default",
	2: "danger",
	3: "link",
};

/** A button's style by its number, as a word. */
export const BUTTON_STYLE: Readonly<Record<number, string>> = {
	1: "primary",
	2: "secondary",
	3: "success",
	4: "danger",
	5: "link",
	6: "premium",
};

/** What a select of each component type chooses from. */
export const SELECT_KIND: Readonly<
	Record<number, "string" | "user" | "role" | "mentionable" | "channel">
> = {
	[COMPONENT.STRING_SELECT]: "string",
	[COMPONENT.USER_SELECT]: "user",
	[COMPONENT.ROLE_SELECT]: "role",
	[COMPONENT.MENTIONABLE_SELECT]: "mentionable",
	[COMPONENT.CHANNEL_SELECT]: "channel",
};

/** Channel types the demo tells apart. */
export const CHANNEL = { CATEGORY: 4 } as const;

/** A channel name as a flow writes it: `*` matches any text. */
export function namePattern(name: string): RegExp {
	return new RegExp(
		"^" +
			name
				.split("*")
				.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
				.join(".*") +
			"$",
	);
}

const SELECTS: readonly number[] = Object.keys(SELECT_KIND).map(Number);

/** What an id names. */
export type NameKind = "user" | "channel" | "role" | "emoji";

/** Names for ids. */
export type Names = Record<string, { kind: NameKind; name: string }>;

/** The name for an id, if `names` has one (ids come from messages: Object.hasOwn first). */
export function nameOf(names: Names, id: string): string | undefined {
	return Object.hasOwn(names, id) ? names[id]!.name : undefined;
}

/**
 * Every component, nested ones (rows, sections' accessories, labels, collapsibles' parts,
 * overflow menus' items) included.
 */
export function allComponents(list: Component[]): Component[] {
	return list.flatMap((c) => [
		c,
		...allComponents(c.components ?? []),
		...(c.accessory ? allComponents([c.accessory]) : []),
		...(c.component ? allComponents([c.component]) : []),
		...(c.items ?? []).flatMap((i) => allComponents(i.components ?? [])),
		...(c.groups ?? []).flatMap((g) => allComponents(g.components)),
	]);
}

const PRESSABLE: readonly number[] = [
	COMPONENT.BUTTON,
	COMPONENT.MENU_ACTION_ITEM,
];

/**
 * Whether a component is pressed: a button, or an overflow menu's item (both send their
 * custom_id). A flow's `click: n` counts these, in the message's order.
 */
export function pressable(c: Component): boolean {
	return PRESSABLE.includes(c.type);
}

/** A button's text: its label, or its emoji. */
export function buttonText(b: Component): string {
	// a custom emoji shows as :name:, a unicode one as itself
	const emoji = b.emoji?.id ? `:${b.emoji.name}:` : (b.emoji?.name ?? "");
	return [emoji, b.label ?? ""].filter((x) => x).join(" ");
}

/**
 * The button (or overflow menu item) `text` names: by label, emoji, label with emoji, or
 * custom_id.
 */
export function findButton(
	m: { components: Component[] },
	text: string,
): Component | undefined {
	const buttons = allComponents(m.components).filter(pressable);
	return (
		buttons.find((b) => b.label === text) ??
		buttons.find((b) => buttonText(b) === text) ??
		buttons.find(
			(b) => b.emoji?.name === text || `:${b.emoji?.name}:` === text,
		) ??
		buttons.find((b) => b.custom_id === text)
	);
}

/** A select menu, the first one or the one with this placeholder. */
export function findSelect(
	m: { components: Component[] },
	placeholder?: string,
): Component | undefined {
	return allComponents(m.components).find(
		(c) =>
			SELECTS.includes(c.type) &&
			(placeholder === undefined ||
				c.placeholder === placeholder ||
				c.custom_id === placeholder),
	);
}

/** Discord markup with mentions, custom emoji and timestamps as text (for transcripts). */
export function plainText(text: string, names: Names): string {
	const name = (id: string, fallback: string) =>
		nameOf(names, id) ?? fallback;
	return text
		.replace(/<@!?(\d+)>/g, (_, id: string) => "@" + name(id, "unknown"))
		.replace(/<@&(\d+)>/g, (_, id: string) => "@" + name(id, "role"))
		.replace(/<#(\d+)>/g, (_, id: string) => "#" + name(id, "channel"))
		.replace(/<a?:(\w+):\d+>/g, ":$1:")
		.replace(/<t:(-?\d+)(?::\w)?>/g, (_, s: string) =>
			new Date(Number(s) * 1000).toISOString(),
		)
		.replace(/<\/([\w -]+):\d+>/g, (_, cmd: string) => "/" + cmd);
}

/** The text a message shows: content, embeds, layout texts, files, poll; one string per part. */
function messageParts(m: ViewMessage, names: Names): string[] {
	const t = (s: string | undefined) => (s ? plainText(s, names) : "");
	const parts: string[] = [];
	if (m.flags & FLAG.LOADING) parts.push("(thinking…)");
	if (m.content) parts.push(t(m.content));
	for (const e of m.embeds) {
		const lines = [
			e.author?.name,
			e.title && `**${t(e.title)}**`,
			t(e.description),
			...(e.fields ?? []).map((f) => `${t(f.name)}: ${t(f.value)}`),
			e.footer?.text,
		].filter((x) => x);
		parts.push("> " + lines.join("\n> "));
	}
	for (const c of allComponents(m.components)) {
		if (c.type === COMPONENT.TEXT_DISPLAY) parts.push(t(c.content));
		else if (c.type === COMPONENT.FILE)
			parts.push(`[file ${c.file?.url ?? ""}]`);
		else if (c.type === COMPONENT.MEDIA_GALLERY)
			parts.push(
				`[gallery: ${(c.items ?? []).map((i) => i.media?.url ?? "").join(", ")}]`,
			);
		else if (c.type === COMPONENT.COLLAPSIBLE)
			parts.push(
				`[collapsible: ${(c.items ?? []).map((i) => i.label ?? "").join(" / ")}]`,
			);
	}
	for (const a of m.attachments) parts.push(`[attachment ${a.filename}]`);
	if (m.poll)
		parts.push(
			`[poll] ${m.poll.question.text ?? ""}: ${m.poll.answers
				.map((a) => a.poll_media.text ?? "")
				.join(" / ")}`,
		);
	return parts;
}

/**
 * One button, select or overflow menu as text: "[Label]", a link button "[Label](<url>)",
 * "(off)" after a disabled one, a select "⟨select: placeholder⟩", a menu "⟨⋯ [A] [B]⟩".
 */
export function controlText(c: Component): string {
	if (c.type === COMPONENT.OVERFLOW_MENU)
		return `⟨⋯ ${(c.groups ?? [])
			.flatMap((g) => g.components)
			.map(controlText)
			.join(" ")}⟩`;
	if (!pressable(c)) return `⟨select: ${c.placeholder ?? c.custom_id ?? ""}⟩`;
	const label = `[${buttonText(c)}]`;
	return (
		(c.url ? `${label}(<${c.url}>)` : label) + (c.disabled ? "(off)" : "")
	);
}

/** The interactive parts of a message as text: "[Join] [Rules]", "⟨select: Roles⟩". */
export function controlsText(m: ViewMessage): string[] {
	const lines: string[] = [];
	const walk = (list: Component[]) => {
		for (const c of list) {
			if (c.type === COMPONENT.ROW) {
				const items = (c.components ?? []).map(controlText);
				if (items.length) lines.push(items.join(" "));
			} else {
				if (
					c.accessory?.type === COMPONENT.BUTTON ||
					c.accessory?.type === COMPONENT.OVERFLOW_MENU
				)
					lines.push(controlText(c.accessory));
				if (c.components) walk(c.components);
				if (c.type === COMPONENT.COLLAPSIBLE)
					for (const i of c.items ?? []) walk(i.components ?? []);
			}
		}
	};
	walk(m.components);
	return lines;
}

/** A message as a few lines of text, for snapshots of a flow and the demo's "copy". */
export function messageTranscript(m: ViewMessage, names: Names): string {
	const tags = [
		m.ephemeralFor
			? `only ${nameOf(names, m.ephemeralFor) ?? "someone"}`
			: "",
		m.edited ? "edited" : "",
		m.interaction
			? `${m.interaction.user} used ${m.interaction.name ? "/" + m.interaction.name : "a component"}`
			: "",
	].filter((x) => x);
	const head = `${m.author.name}${tags.length ? ` (${tags.join(", ")})` : ""}:`;
	const body = [
		...messageParts(m, names),
		...controlsText(m),
		...(m.reactions.length
			? [m.reactions.map((r) => `${r.emoji} ${r.count}`).join("  ")]
			: []),
	];
	return [head, ...body.flatMap((b) => b.split("\n").map((l) => "  " + l))]
		.join("\n")
		.replace(/\s+$/gm, "");
}

/** What a template's sigil names: `{#x}` a channel, `{@x}` a role, `{x}` a user. */
const SIGIL_KINDS = new Map([
	["#", "channel"],
	["@", "role"],
]);

/**
 * A flow text's templates as the user would type them and the transcript shows them:
 * `{#welcome}` is #welcome, `{member}` @member, `{member.id}` their id.
 */
export function typed(text: string, names: Names = {}): string {
	const idOf = (kind: string, name: string) =>
		Object.entries(names).find(
			([, n]) => n.kind === kind && n.name === name,
		)?.[0];
	return text.replace(
		// the emoji form first: the general form would take {:wave:} for a member's name
		/\{:(\w+):\}|\{([#@]?)([^{}]+?)(\.id)?\}/g,
		(all, emoji: string, sigil: string, name: string, id: string) => {
			if (emoji) return `:${emoji}:`;
			const kind = SIGIL_KINDS.get(sigil) ?? "user";
			if (id) return idOf(kind, name) ?? all;
			if (sigil) return sigil + name;
			return idOf("user", name) ? `@${name}` : all;
		},
	);
}

/**
 * The message a step acts on: from `list` (newest first), the ones `ref` names (who sent
 * it, text it shows, its place from the newest), then the newest that `has` what the step
 * needs, or the one at `ref.last` if it has it. The runner and the demo's animation both
 * pick with this.
 */
export function pickMessage<M>(
	list: readonly M[],
	viewOf: (m: M) => ViewMessage,
	ref: { from?: string; contains?: string; last?: number } | undefined,
	has: (m: ViewMessage) => boolean,
	names: Names,
): M | undefined {
	const matching = list.filter((m) => {
		const v = viewOf(m);
		if (ref?.from === "bot" && !v.author.bot) return false;
		if (ref?.from && ref.from !== "bot" && v.author.name !== ref.from)
			return false;
		return (
			!ref?.contains ||
			messageTranscript(v, names).includes(typed(ref.contains, names))
		);
	});
	const m =
		ref?.last !== undefined
			? matching[ref.last - 1]
			: matching.find((x) => has(viewOf(x)));
	return m !== undefined && has(viewOf(m)) ? m : undefined;
}
