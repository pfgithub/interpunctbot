// `/panel` opens a private
// builder for a message with buttons, instead of the panel editor (newpanel, editpanel,
// sendpanel) and grantrolebtn (one message per role button, with no text).
//
// The builder shows the message as it will look. One role menu adds a button per role,
// named after it and with the server emoji of the same name, so twenty roles take one
// menu, not twenty commands. "Write the text" sets the line on top, "Add a link" a link
// button; pressing a button in the preview opens its page (text, emoji, color, role or
// link, order, Remove). "Post in" picks the channel and Post posts it.
//
// Changing it later: Apps → interpunct → Edit buttons on the posted message opens the same
// builder with its text and buttons, and Save changes it in place; "Post a copy" posts it
// somewhere else too. Saved panels from the old editor open from a menu in the builder.
//
// The posted buttons are GRANTROLE buttons (buttons.ts), so a member
// presses once to get a role and again to take it off.

import { backToSettings } from "../settings/back";
import { ChannelType } from "discord-api-types/v10";
import {
	inServer,
	boxValue,
	button,
	canManageRole,
	channelSelect,
	command,
	container,
	denial,
	designGist,
	designHint,
	designLayout,
	dropBlocks,
	fitsLimits,
	element,
	labelled,
	layout,
	messageAction,
	modal,
	modalText,
	postedDesign,
	raw,
	readBox,
	rowsAsBlock,
	reply,
	roleSelect,
	row,
	select,
	takeLinkRows,
	textBlock,
	textInput,
	type Command,
	type GuildCtx,
	type Design,
	type FetchedMessage,
	type Response,
	type View,
	type InServer,
	type Update,
} from "../../framework";
import type { FetchedButton } from "../../framework/context";
import {
	invalidLabel,
	invalidURL,
	managesServer,
	panelMessage,
	type PanelButton,
	type SavedPanel,
	type Style,
} from "./panel";
import { inertButton } from "./buttons";
import { loadPanel, recentPanels } from "./storage";

/** The builder holds its preview too: 4 rows of 5 keep it under Discord's 40 components. */
const MAX_BUTTONS = 20;
const MAX_TEXT = 2000;
/** the emoji menu: 24 emojis and "No emoji" */
const MAX_EMOJIS = 24;
const NONE = "none";
const ON = 0x23a55a;

type Emoji = { id: string; name: string };

type State = {
	/** the text above the buttons; with a design, its texts (one per line) */
	text: string;
	/** a fancy message from the website, above the buttons (no link rows of its own: they're buttons) */
	design?: Design;
	buttons: PanelButton[];
	/** where Post and Post a copy go */
	channel: string;
	/** the posted message Save changes */
	posted?: { channel: string; message: string; fancy?: true };
	/** the button whose page is open */
	pick?: number;
	/** what the last press did, under the preview */
	note?: string;
	emojis: Emoji[];
	/** saved panels of the old editor: "g" the server's, "u" the member's own */
	saved: { owner: "g" | "u"; name: string }[];
	/** opened from /settings: a way back to it */
	settings?: true;
};

type Msg =
	| { t: "text" }
	| { t: "link" }
	| { t: "roles"; values: string[] }
	| { t: "pick"; i: number }
	| { t: "label" }
	| { t: "url" }
	| { t: "emoji"; values: string[] }
	| { t: "color"; values: string[] }
	| { t: "role"; values: string[] }
	| { t: "move"; by: -1 | 1 }
	| { t: "remove" }
	| { t: "done" }
	| { t: "channel"; values: string[] }
	| { t: "post" }
	| { t: "save" }
	| { t: "copy" }
	| { t: "open"; values: string[] }
	| { t: "settings" };

const COLORS: { value: Style; label: string; style: number }[] = [
	{ value: "secondary", label: "Grey", style: 2 },
	{ value: "primary", label: "Blurple", style: 1 },
	{ value: "accept", label: "Green", style: 3 },
	{ value: "deny", label: "Red", style: 4 },
];

const and = (items: readonly string[]) =>
	items.length < 2
		? items.join("")
		: `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

const emojiText = (id: string | undefined, emojis: readonly Emoji[]) => {
	if (!id) return undefined;
	if (id.startsWith("<")) return id;
	const e = emojis.find((x) => x.id === id);
	return e ? `<:${e.name}:${id}>` : id;
};

/** "Minecraft" and "minecraft" match: lower case, letters and digits only. */
const bare = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

// ---------------------------------------------------------------- rendering

function previewButton(b: PanelButton, i: number, s: State) {
	const emoji = emojiText(b.emoji, s.emojis);
	return button<Msg>({
		label: b.action.kind === "link" ? `🔗 ${b.label}` : b.label || "​",
		...(emoji ? { emoji } : {}),
		style:
			b.action.kind === "link"
				? "secondary"
				: b.color === "accept"
					? "success"
					: b.color === "deny"
						? "danger"
						: b.color,
		on: { t: "pick", i },
	});
}

function render(s: State) {
	return s.pick !== undefined && s.buttons[s.pick]
		? renderButton(s, s.pick)
		: renderMessage(s);
}

function renderMessage(s: State) {
	const rows = [];
	for (let i = 0; i < s.buttons.length; i += 5)
		rows.push(
			row<Msg>(
				...s.buttons
					.slice(i, i + 5)
					.map((b, j) => previewButton(b, i + j, s)),
			),
		);
	const room = MAX_BUTTONS - s.buttons.length;
	const where = s.posted
		? `Posted in <#${s.posted.channel}>: **Save** changes it there.`
		: "Members press a role's button to get it, and again to take it off.";
	return layout<Msg>([
		...(s.settings
			? [
					row<Msg>(
						button({
							label: "‹ All settings",
							on: { t: "settings" },
						}),
					),
				]
			: []),
		container<Msg>({ accent: s.posted ? ON : undefined }, [
			textBlock(
				raw(
					`## 🔘 A message with buttons\n-# ${where}${s.buttons.length ? " Press a button to change it." : ""}`,
				),
			),
			textBlock(
				raw(
					s.design
						? `-# ✨ A design from the website: it shows in full once posted.\n${s.text}`
						: s.text ||
								"-# No text yet: **Write the text** puts a line above the buttons.",
				),
			),
			...rows,
			...(s.note ? [textBlock(raw(`-# ${s.note}`))] : []),
		]),
		row<Msg>(
			button({ label: "Write the text", emoji: "✏️", on: { t: "text" } }),
			button({
				label: "Add a link",
				emoji: "🔗",
				disabled: room <= 0,
				on: { t: "link" },
			}),
		),
		...(room > 0
			? [
					row<Msg>(
						roleSelect<Msg>({
							placeholder: "Add role buttons",
							min: 1,
							max: Math.min(room, 25),
							on: { t: "roles", values: [] },
						}),
					),
				]
			: []),
		...(s.saved.length && !s.buttons.length && !s.posted
			? [
					row<Msg>(
						select<Msg>({
							placeholder: "Or open a saved panel",
							options: s.saved.slice(0, 25).map((p) => ({
								label: p.name.slice(0, 100),
								value: `${p.owner}:${p.name}`.slice(0, 100),
								description:
									p.owner === "g" ? "The server's" : "Yours",
							})),
							on: { t: "open", values: [] },
						}),
					),
				]
			: []),
		row<Msg>(
			channelSelect<Msg>({
				placeholder: s.posted ? "Post a copy in" : "Post in",
				min: 1,
				max: 1,
				defaults: [s.channel],
				channelTypes: [
					ChannelType.GuildText,
					ChannelType.GuildAnnouncement,
				],
				on: { t: "channel", values: [] },
			}),
		),
		row<Msg>(
			...(s.posted
				? [
						button<Msg>({
							label: "Save",
							style: "primary",
							on: { t: "save" },
						}),
						button<Msg>({
							label: "Post a copy",
							on: { t: "copy" },
						}),
					]
				: [
						button<Msg>({
							label: "Post",
							style: "primary",
							disabled: !s.buttons.length && !s.text,
							on: { t: "post" },
						}),
					]),
		),
	]);
}

function sentence(b: PanelButton): string {
	switch (b.action.kind) {
		case "role":
			return b.action.role_id
				? `Gives <@&${b.action.role_id}> to whoever presses it, and takes it back when they press it again.`
				: "Choose the role it gives.";
		case "link":
			return `Opens ${b.action.url ?? "a link"}.`;
		case "nothing":
			return "Does nothing when pressed.";
		default:
			return "Does something inter·punct can't change here.";
	}
}

function renderButton(s: State, i: number) {
	const b = s.buttons[i]!;
	return layout<Msg>([
		container<Msg>({}, [
			textBlock(
				raw(
					`## Button ${i + 1} of ${s.buttons.length}\n${sentence(b)}`,
				),
			),
			row<Msg>(previewButton(b, i, s)),
		]),
		row<Msg>(
			button({ label: "Change the text", on: { t: "label" } }),
			...(b.action.kind === "link"
				? [button<Msg>({ label: "Change the link", on: { t: "url" } })]
				: []),
		),
		row<Msg>(
			select<Msg>({
				placeholder: "No emoji",
				options: [
					{ label: "No emoji", value: NONE, default: !b.emoji },
					...s.emojis.map((e) => ({
						label: e.name,
						value: e.id,
						emoji: `<:${e.name}:${e.id}>`,
						default: b.emoji === e.id,
					})),
				],
				on: { t: "emoji", values: [] },
			}),
		),
		...(b.action.kind === "link"
			? []
			: [
					row<Msg>(
						select<Msg>({
							placeholder: "Color",
							options: COLORS.map((c) => ({
								label: c.label,
								value: c.value,
								default: c.value === b.color,
							})),
							on: { t: "color", values: [] },
						}),
					),
				]),
		...(b.action.kind === "role"
			? [
					row<Msg>(
						roleSelect<Msg>({
							placeholder: "The role it gives",
							min: 1,
							max: 1,
							defaults: b.action.role_id
								? [b.action.role_id]
								: [],
							on: { t: "role", values: [] },
						}),
					),
				]
			: []),
		row<Msg>(
			button({
				label: "Earlier",
				emoji: "◀️",
				disabled: i === 0,
				on: { t: "move", by: -1 },
			}),
			button({
				label: "Later",
				emoji: "▶️",
				disabled: i === s.buttons.length - 1,
				on: { t: "move", by: 1 },
			}),
			button({ label: "Remove", style: "danger", on: { t: "remove" } }),
			button({ label: "Done", style: "primary", on: { t: "done" } }),
		),
	]);
}

// ---------------------------------------------------------------- forms

function textForm(s: State) {
	const value = boxValue(s.text, s.design);
	return modal<Msg>({
		title: "The message's text",
		keepDraft: false,
		items: [
			labelled({
				label: "Text",
				description:
					"Shown above the buttons. Markdown works. Or a design code from the website.",
				key: "text",
				input: textInput({
					style: "paragraph",
					required: false,
					maxLength: 4000,
					placeholder:
						"Pick the games you play to see their channels.",
					...(value ? { value } : {}),
				}),
			}),
			modalText(
				raw(
					designHint(
						s.text ||
							"Pick the games you play to see their channels.",
						s.design,
						["buttons"],
					),
				),
			),
		],
		on: { t: "text" },
	});
}

function linkForm(b?: PanelButton) {
	const url = b?.action.kind === "link" ? b.action.url : undefined;
	return modal<Msg>({
		title: b ? "The button's link" : "A link button",
		keepDraft: false,
		items: [
			...(b
				? []
				: [
						labelled({
							label: "Text",
							key: "label",
							input: textInput({
								maxLength: 80,
								placeholder: "Rules",
							}),
						}),
					]),
			labelled({
				label: "Link",
				key: "url",
				input: textInput({
					maxLength: 512,
					placeholder: "https://",
					...(url ? { value: url } : {}),
				}),
			}),
		],
		on: { t: b ? "url" : "link" },
	});
}

function labelForm(b: PanelButton) {
	return modal<Msg>({
		title: "The button's text",
		keepDraft: false,
		items: [
			labelled({
				label: "Text",
				description: "Empty is fine when it has an emoji.",
				key: "label",
				input: textInput({
					required: false,
					maxLength: 80,
					...(b.label ? { value: b.label } : {}),
				}),
			}),
		],
		on: { t: "label" },
	});
}

// ---------------------------------------------------------------- answering

const warn = (text: string) =>
	reply(raw(text), { visibility: "private", tone: "warning" });

/** Why the presser can't put a button giving `id` on a message. */
function cantUse(ctx: GuildCtx, id: string): string | undefined {
	const guildId = ctx.guild.id;
	const role = ctx.guilds.role(guildId, id);
	if (id === guildId) return "@everyone can't be given with a button.";
	if (!role) return "That role was deleted.";
	if (role.managed)
		return `<@&${id}> belongs to an integration (like a bot's own role or the Server Booster role), so nobody can give it.`;
	const runner = canManageRole(ctx, id, "runner");
	if (runner === "permission")
		return "You need the **Manage Roles** permission to make role buttons.";
	if (runner === "position")
		return `You can't give <@&${id}>: it isn't below your highest role.`;
	const bot = canManageRole(ctx, id, "bot");
	if (bot === "permission")
		return "I need the **Manage Roles** permission to give roles. Give it to my role in Server Settings → Roles.";
	if (bot === "position")
		return `I can't give <@&${id}>: it isn't below my highest role. Drag my role above it in Server Settings → Roles.`;
	return undefined;
}

const saved = (s: State): SavedPanel => {
	const rows: PanelButton[][] = [];
	for (let i = 0; i < s.buttons.length; i += 5)
		rows.push(s.buttons.slice(i, i + 5));
	return { rows, ...(s.text && !s.design ? { content: s.text } : {}) };
};

/** The message to post, or why it can't be; `fancy`: it replaces a fancy message. */
function message(
	ctx: GuildCtx,
	s: State,
	fancy = false,
): { message: View } | { error: string } {
	if (!s.buttons.length && !s.text)
		return { error: "Add a button or write some text first." };
	const shown = panelMessage(ctx, saved(s), "send");
	if ("error" in shown || (!s.design && !fancy)) return shown;
	// the buttons where the design's Role buttons block is (else under it); a fancy message
	// can't go back to plain: its text in a layout
	const rows = (shown.message.rows ?? []).map((r) => row(...r));
	const view: View = s.design
		? designLayout(s.design, (t) => raw(t), { buttons: rows })
		: { layout: [...(s.text ? [textBlock(raw(s.text))] : []), ...rows] };
	if (!fitsLimits(view))
		return {
			error: "The design and the buttons are too many parts for one message. Make the design smaller, or take some buttons off.",
		};
	return { message: view };
}

async function emojisOf(ctx: GuildCtx, guildId: string): Promise<Emoji[]> {
	const ids = ctx.guilds.emojiIds(guildId).slice(0, MAX_EMOJIS);
	const found = await Promise.all(
		ids.map(async (id) => {
			const e = await ctx.discord
				.emoji(guildId, id)
				.catch(() => undefined);
			return e ? { id: e.id, name: e.name } : undefined;
		}),
	);
	return found.flatMap((e) => (e ? [e] : []));
}

async function stateOf(
	ctx: GuildCtx,
	more: Partial<State> = {},
): Promise<State> {
	const guildId = ctx.guild.id;
	const listed = async (owner: "g" | "u", id: string) =>
		(await recentPanels(id).catch(() => [])).map((p) => ({
			owner,
			name: p.name,
		}));
	return {
		text: "",
		buttons: [],
		channel: ctx.channelId,
		emojis: await emojisOf(ctx, guildId),
		saved: [
			...(await listed("g", guildId)),
			...(await listed("u", ctx.user.id)),
		],
		...more,
	};
}

/** Each role becomes a button named after it, with the server emoji of the same name. */
function addRoles(ctx: GuildCtx, s: State, ids: string[]) {
	const guildId = ctx.guild.id;
	for (const id of ids) {
		const no = cantUse(ctx, id);
		if (no) return { response: warn(no) };
	}
	const has = new Set(
		s.buttons.flatMap((b) =>
			b.action.kind === "role" && b.action.role_id
				? [b.action.role_id]
				: [],
		),
	);
	const fresh = ids.filter((id) => !has.has(id));
	const added: PanelButton[] = fresh.map((id) => {
		const name = ctx.guilds.role(guildId, id)?.name ?? "";
		const emoji = s.emojis.find((e) => bare(e.name) === bare(name));
		return {
			color: "secondary",
			label: name.slice(0, 80),
			...(emoji ? { emoji: emoji.id } : {}),
			action: { kind: "role", role_id: id, role_name: name },
		};
	});
	const skipped = ids.filter((id) => has.has(id));
	return {
		state: {
			...s,
			buttons: [...s.buttons, ...added].slice(0, MAX_BUTTONS),
			note: skipped.length
				? `${and(skipped.map((id) => `<@&${id}>`))} ${skipped.length === 1 ? "has a button" : "have buttons"} already.`
				: undefined,
		},
	};
}

/** Write the text: the form, then plain text or a design (its link buttons join the buttons). */
function setText(ctx: GuildCtx, s: State): Update<State, Msg> {
	const plain = { ...s, note: undefined };
	if (!ctx.input?.fields.has("text")) return { modal: textForm(s) };
	const box = readBox(ctx.input.text("text"), (t) => t, ["buttons"]);
	if ("problem" in box) return { response: warn(box.problem) };
	if (!box.design) {
		if (box.text.length > MAX_TEXT)
			return {
				response: warn(
					`The text can have at most ${MAX_TEXT} characters. For more, make it a design on the website.`,
				),
			};
		return {
			state: { ...plain, text: box.text, design: undefined },
		};
	}
	// the design's own link buttons join the message's buttons, where they go
	const { design, links } = takeLinkRows(box.design);
	const buttons = [
		...s.buttons,
		...links.map((l): PanelButton => ({
			color: "secondary",
			label: l.label,
			...(l.emoji ? { emoji: l.emoji } : {}),
			action: { kind: "link", url: l.url },
		})),
	];
	return {
		state: {
			...plain,
			text: designGist(design).trim() || "🖼️",
			design,
			buttons: buttons.slice(0, MAX_BUTTONS),
			note:
				buttons.length > MAX_BUTTONS
					? `Only ${MAX_BUTTONS} buttons fit: the design's last links were left out.`
					: links.length
						? "The design's link buttons are with the other buttons now."
						: undefined,
		},
	};
}

/** A saved panel of the old editor (`g:` the server's, `u:` the user's), opened in the builder. */
async function openSaved(
	ctx: GuildCtx,
	s: State,
	value: string | undefined,
): Promise<Update<State, Msg>> {
	const plain = { ...s, note: undefined };
	const [owner, ...rest] = (value ?? "").split(":");
	const name = rest.join(":");
	if (owner === "g" && !(await managesServer(ctx))) return {};
	const found = await loadPanel(
		owner === "g" ? ctx.guild.id : ctx.user.id,
		name,
	);
	if (!found) return { response: warn("That panel was deleted.") };
	return {
		state: {
			...plain,
			text: found.panel.content ?? "",
			design: undefined,
			buttons: found.panel.rows.flat().slice(0, MAX_BUTTONS),
		},
	};
}

/** Post (or post a copy of) the message in the chosen channel. */
async function post(
	ctx: GuildCtx,
	s: State,
	copy: boolean,
): Promise<Update<State, Msg>> {
	const plain = { ...s, note: undefined };
	const shown = message(ctx, s);
	if ("error" in shown) return { response: warn(shown.error) };
	const sent = await ctx.discord.send(s.channel, shown.message);
	return {
		state: {
			...plain,
			posted: !copy
				? {
						channel: s.channel,
						message: sent.id,
						...(s.design ? { fancy: true as const } : {}),
					}
				: s.posted,
			note: copy ? `Posted a copy in <#${s.channel}>.` : undefined,
		},
	};
}

/** Save: edit the posted message in place. */
async function saveInPlace(
	ctx: GuildCtx,
	s: State,
): Promise<Update<State, Msg>> {
	const plain = { ...s, note: undefined };
	if (!s.posted) return {};
	const shown = message(ctx, s, !!s.posted.fancy);
	if ("error" in shown) return { response: warn(shown.error) };
	await ctx.discord.edit(s.posted.channel, s.posted.message, shown.message);
	return {
		state: {
			...plain,
			posted: {
				...s.posted,
				...(s.design || s.posted.fancy ? { fancy: true as const } : {}),
			},
			note: "Saved.",
		},
	};
}

export const panelBuilder = element<State, Msg, InServer>({
	kind: "PANEL_BUILD",
	openedBy: { slash: "panel" },
	requires: { guild: true, runner: ["manage_server"] },
	encode(msg) {
		switch (msg.t) {
			case "pick":
				return ["p", String(msg.i)];
			case "move":
				return ["m", msg.by === 1 ? "1" : "0"];
			default:
				return [TAG[msg.t]];
		}
	},
	decode([tag, a, ...rest]) {
		const values = a === undefined ? [] : [a, ...rest];
		switch (tag) {
			case "p":
				return a && /^\d+$/.test(a)
					? { t: "pick", i: Number(a) }
					: undefined;
			case "m":
				return { t: "move", by: a === "1" ? 1 : -1 };
		}
		const t = (Object.keys(TAG) as (keyof typeof TAG)[]).find(
			(k) => TAG[k] === tag,
		);
		if (!t) return undefined;
		return WITH_VALUES.has(t) ? { t, values } : ({ t } as Msg);
	},
	render,
	async update(s, msg, ctx) {
		const b = s.pick === undefined ? undefined : s.buttons[s.pick];
		const fields = ctx.input?.fields;
		const at = (next: Partial<PanelButton>) =>
			b && s.pick !== undefined
				? {
						state: {
							...s,
							buttons: s.buttons.map((x, i) =>
								i === s.pick ? { ...x, ...next } : x,
							),
						},
					}
				: {};
		const plain = { ...s, note: undefined };
		switch (msg.t) {
			case "text":
				return setText(ctx, s);
			case "roles":
				return addRoles(ctx, plain, msg.values);
			case "link": {
				if (!fields?.has("url")) return { modal: linkForm() };
				const label = ctx.input!.text("label").trim();
				const url = ctx.input!.text("url").trim();
				const bad = invalidLabel(label) ?? invalidURL(url);
				if (bad) return { response: warn(bad) };
				return {
					state: {
						...plain,
						buttons: [
							...s.buttons,
							{
								color: "secondary",
								label,
								action: { kind: "link", url },
							} satisfies PanelButton,
						].slice(0, MAX_BUTTONS),
					},
				};
			}
			case "pick":
				return msg.i < s.buttons.length
					? { state: { ...plain, pick: msg.i } }
					: {};
			case "label": {
				if (!b) return {};
				if (!fields?.has("label")) return { modal: labelForm(b) };
				const label = ctx.input!.text("label").trim();
				if (!label && !b.emoji)
					return {
						response: warn("A button needs text or an emoji."),
					};
				return at({ label });
			}
			case "url": {
				if (b?.action.kind !== "link") return {};
				if (!fields?.has("url")) return { modal: linkForm(b) };
				const url = ctx.input!.text("url").trim();
				const bad = invalidURL(url);
				if (bad) return { response: warn(bad) };
				return at({ action: { kind: "link", url } });
			}
			case "emoji": {
				if (!b) return {};
				const id = msg.values[0];
				if (!id || id === NONE) {
					if (!b.label)
						return {
							response: warn("A button needs text or an emoji."),
						};
					const { emoji: _, ...rest } = b;
					return {
						state: {
							...s,
							buttons: s.buttons.map((x, i) =>
								i === s.pick ? rest : x,
							),
						},
					};
				}
				return at({ emoji: id });
			}
			case "color": {
				const c = COLORS.find((x) => x.value === msg.values[0]);
				return c ? at({ color: c.value }) : {};
			}
			case "role": {
				const id = msg.values[0];
				if (!id || b?.action.kind !== "role") return {};
				const no = cantUse(ctx, id);
				if (no) return { response: warn(no) };
				const name = ctx.guilds.role(ctx.guild.id, id)?.name ?? "";
				return at({
					action: { kind: "role", role_id: id, role_name: name },
				});
			}
			case "move": {
				if (s.pick === undefined) return {};
				const to = s.pick + msg.by;
				if (to < 0 || to >= s.buttons.length) return {};
				const buttons = [...s.buttons];
				[buttons[s.pick], buttons[to]] = [
					buttons[to]!,
					buttons[s.pick]!,
				];
				return { state: { ...s, buttons, pick: to } };
			}
			case "remove":
				return s.pick === undefined
					? {}
					: {
							state: {
								...plain,
								buttons: s.buttons.filter(
									(_, i) => i !== s.pick,
								),
								pick: undefined,
							},
						};
			case "done":
				return { state: { ...plain, pick: undefined } };
			case "settings":
				return { response: await backToSettings(ctx) };
			case "channel":
				return msg.values[0]
					? { state: { ...plain, channel: msg.values[0] } }
					: {};
			case "open":
				return await openSaved(ctx, s, msg.values[0]);
			case "post":
			case "copy":
				return await post(ctx, s, msg.t === "copy");
			case "save":
				return await saveInPlace(ctx, s);
		}
	},
});

const TAG = {
	text: "t",
	link: "l",
	roles: "r",
	label: "x",
	url: "u",
	emoji: "e",
	color: "c",
	role: "o",
	remove: "d",
	done: "n",
	channel: "h",
	post: "s",
	save: "v",
	copy: "y",
	open: "w",
	settings: "g",
} as const;
const WITH_VALUES: ReadonlySet<string> = new Set([
	"roles",
	"emoji",
	"color",
	"role",
	"channel",
	"open",
]);

export const panelCommand: Command = command({
	name: "panel",
	docs: {
		path: "/help/buttons/panel",
		usage: "panel",
		description:
			"Post a message with buttons that give members roles or open links, or change one you posted.",
		examples: [],
		noExamples: "The builder is interactive: see the guide above.",
	},
	args: {},
	requires: { guild: true, runner: ["manage_server"] },
	async run(ctx) {
		return panelBuilder.create(ctx, await stateOf(ctx), {
			visibility: "private",
		});
	},
});

// ---------------------------------------------------------------- a posted message

const STYLE_COLOR: Record<number, Style> = {
	1: "primary",
	2: "secondary",
	3: "accept",
	4: "deny",
};

/** A posted button as the builder has it; undefined if it isn't a panel's. */
function fromPosted(ctx: GuildCtx, b: FetchedButton): PanelButton | undefined {
	const common = {
		color: STYLE_COLOR[b.style] ?? "secondary",
		label: b.label ?? "",
		// a custom emoji by its id, as the builder keeps them
		...(b.emoji
			? { emoji: /^<a?:\w*:(\d+)>$/.exec(b.emoji)?.[1] ?? b.emoji }
			: {}),
	};
	if (b.url) return { ...common, action: { kind: "link", url: b.url } };
	if (b.customId === inertButton.id())
		return { ...common, action: { kind: "nothing" } };
	const role = /^GRANTROLE\|(\d+)(?:\|\d+)?$/.exec(b.customId ?? "")?.[1];
	if (!role) return undefined;
	return {
		...common,
		action: {
			kind: "role",
			role_id: role,
			role_name: ctx.guilds.role(ctx.guild.id, role)?.name ?? "",
		},
	};
}

/**
 * A posted message's text, or its design: what's above its rows of buttons (all of them
 * the builder's). A fancy message of one plain text is plain text again.
 */
function postedText(m: FetchedMessage): { text: string; design?: Design } {
	if (!m.layout) return { text: m.content.replaceAll("​", "").trim() };
	const posted = postedDesign(m);
	if (typeof posted === "string") return { text: "" };
	// every row is the builder's: one Role buttons block where the first was
	const d = rowsAsBlock(posted, "buttons");
	const rest = dropBlocks(d);
	const last = d.at(-1);
	// a text with the buttons under it is plain text again
	return rest.length === 1 &&
		rest[0]!.type === 10 &&
		d.length === 2 &&
		last?.type === 1
		? { text: rest[0]!.content }
		: { text: designGist(d).trim() || "🖼️", design: d };
}

function postedButtons(ctx: GuildCtx, m: FetchedMessage) {
	const all = (m.buttons ?? []).flat();
	const parsed = all.map((b) => fromPosted(ctx, b));
	// links alone (a design's own) don't make it a message with role buttons
	return all.some((b) => b.style !== 5) && parsed.every((b) => b)
		? (parsed as PanelButton[])
		: undefined;
}

export const editButtonsAction = messageAction({
	id: "buttons",
	label: "Edit buttons",
	async offer(ctx, m) {
		return (
			inServer(ctx) &&
			m.authorId === ctx.guilds.botUserId &&
			!!postedButtons(ctx, m) &&
			(await managesServer(ctx))
		);
	},
	async run(ctx, m): Promise<Response> {
		const no = await denial(
			ctx,
			{ guild: true, runner: ["manage_server"] },
			"change this message",
		);
		// the denial covers outside servers too (it requires one)
		if (no || !inServer(ctx))
			return reply(no ?? "This only works in a server.", {
				visibility: "private",
				tone: "warning",
			});
		const buttons = postedButtons(ctx, m);
		if (m.authorId !== ctx.guilds.botUserId || !buttons)
			return warn("That message isn't one of mine with buttons.");
		return panelBuilder.create(
			ctx,
			await stateOf(ctx, {
				...postedText(m),
				buttons: buttons.slice(0, MAX_BUTTONS),
				channel: m.channelId,
				posted: {
					channel: m.channelId,
					message: m.id,
					...(m.layout ? { fancy: true as const } : {}),
				},
			}),
			{ visibility: "private" },
		);
	},
});

/** /settings: a new role buttons message, in place of the pressed message. */
export async function roleButtonsPage(ctx: GuildCtx): Promise<Response> {
	return panelBuilder.swapIn(ctx, await stateOf(ctx, { settings: true }));
}
