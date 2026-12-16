// What the /panel builder shows: the message as it will look, a button's page, and the
// forms it opens.

import { ChannelType } from "discord-api-types/v10";
import {
	NONE,
	settingsBackRow,
	ACCENT,
	boxValue,
	button,
	channelSelect,
	container,
	designHint,
	labelled,
	layout,
	MAX_MODAL_TEXT,
	MAX_ROW_BUTTONS,
	MAX_SELECT_OPTIONS,
	MAX_SELECT_OPTION_TEXT,
	modal,
	modalText,
	raw,
	roleSelect,
	row,
	select,
	textBlock,
	textInput,
	type Ctx,
	type Catalog,
} from "../../framework";
import {
	buttonStyle,
	MAX_LABEL,
	MAX_URL,
	type PanelButton,
} from "./stored-panel";
import {
	MAX_BUTTONS,
	type Emoji,
	type State,
	type BuilderMsg,
	COLORS,
	SERVER_PANEL,
	savedPanelValue,
} from "./builder-state";

const emojiText = (id: string | undefined, emojis: readonly Emoji[]) => {
	if (!id) return undefined;
	if (id.startsWith("<")) return id;
	const e = emojis.find((x) => x.id === id);
	return e ? `<:${e.name}:${id}>` : id;
};

// ---------------------------------------------------------------- rendering

function previewButton(b: PanelButton, i: number, s: State) {
	const emoji = emojiText(b.emoji, s.emojis);
	return button<BuilderMsg>({
		label: b.action.kind === "link" ? `🔗 ${b.label}` : b.label || "​",
		...(emoji ? { emoji } : {}),
		style: b.action.kind === "link" ? "secondary" : buttonStyle(b.color),
		on: { t: "pick", i },
	});
}

export function render(s: State, ctx: Ctx) {
	return s.pick !== undefined && s.buttons[s.pick]
		? renderButton(s, s.pick)
		: renderMessage(s, ctx);
}

function renderMessage(s: State, ctx: Ctx) {
	const rows = [];
	for (let i = 0; i < s.buttons.length; i += MAX_ROW_BUTTONS)
		rows.push(
			row<BuilderMsg>(
				...s.buttons
					.slice(i, i + MAX_ROW_BUTTONS)
					.map((b, j) => previewButton(b, i + j, s)),
			),
		);
	const room = MAX_BUTTONS - s.buttons.length;
	const where = s.posted
		? `Posted in <#${s.posted.channel}>: **Save** changes it there.`
		: "Members press a role's button to get it, and again to take it off.";
	return layout<BuilderMsg>([
		...(s.settings
			? [settingsBackRow<BuilderMsg>(ctx.t, { t: "settings" })]
			: []),
		container<BuilderMsg>({ accent: s.posted ? ACCENT.on : undefined }, [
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
		row<BuilderMsg>(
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
					row<BuilderMsg>(
						roleSelect<BuilderMsg>({
							placeholder: "Add role buttons",
							min: 1,
							max: Math.min(room, MAX_SELECT_OPTIONS),
							on: { t: "roles", values: [] },
						}),
					),
				]
			: []),
		...(s.saved.length && !s.buttons.length && !s.posted
			? [
					row<BuilderMsg>(
						select<BuilderMsg>({
							placeholder: "Or open a saved panel",
							options: s.saved
								.slice(0, MAX_SELECT_OPTIONS)
								.map((p) => ({
									label: p.name.slice(
										0,
										MAX_SELECT_OPTION_TEXT,
									),
									value: savedPanelValue(p).slice(
										0,
										MAX_SELECT_OPTION_TEXT,
									),
									description:
										p.owner === SERVER_PANEL
											? "The server's"
											: "Yours",
								})),
							on: { t: "open", values: [] },
						}),
					),
				]
			: []),
		row<BuilderMsg>(
			channelSelect<BuilderMsg>({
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
		row<BuilderMsg>(
			...(s.posted
				? [
						button<BuilderMsg>({
							label: "Save",
							style: "primary",
							on: { t: "save" },
						}),
						button<BuilderMsg>({
							label: "Post a copy",
							on: { t: "copy" },
						}),
					]
				: [
						button<BuilderMsg>({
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
	return layout<BuilderMsg>([
		container<BuilderMsg>({}, [
			textBlock(
				raw(
					`## Button ${i + 1} of ${s.buttons.length}\n${sentence(b)}`,
				),
			),
			row<BuilderMsg>(previewButton(b, i, s)),
		]),
		row<BuilderMsg>(
			button({ label: "Change the text", on: { t: "label" } }),
			...(b.action.kind === "link"
				? [
						button<BuilderMsg>({
							label: "Change the link",
							on: { t: "url" },
						}),
					]
				: []),
		),
		row<BuilderMsg>(
			select<BuilderMsg>({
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
					row<BuilderMsg>(
						select<BuilderMsg>({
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
					row<BuilderMsg>(
						roleSelect<BuilderMsg>({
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
		row<BuilderMsg>(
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

/** The text form's example, as its placeholder and in its design hint. */
const EXAMPLE_TEXT = "Pick the games you play to see their channels.";

export function textForm(t: Catalog, s: State) {
	const value = boxValue(s.text, s.design);
	return modal<BuilderMsg>({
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
					maxLength: MAX_MODAL_TEXT,
					placeholder: EXAMPLE_TEXT,
					...(value ? { value } : {}),
				}),
			}),
			modalText(
				designHint(t, s.text || EXAMPLE_TEXT, s.design, ["buttons"]),
			),
		],
		on: { t: "text" },
	});
}

export function linkForm(b?: PanelButton) {
	const url = b?.action.kind === "link" ? b.action.url : undefined;
	return modal<BuilderMsg>({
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
								maxLength: MAX_LABEL,
								placeholder: "Rules",
							}),
						}),
					]),
			labelled({
				label: "Link",
				key: "url",
				input: textInput({
					maxLength: MAX_URL,
					placeholder: "https://",
					...(url ? { value: url } : {}),
				}),
			}),
		],
		on: { t: b ? "url" : "link" },
	});
}

export function labelForm(b: PanelButton) {
	return modal<BuilderMsg>({
		title: "The button's text",
		keepDraft: false,
		items: [
			labelled({
				label: "Text",
				description: "Empty is fine when it has an emoji.",
				key: "label",
				input: textInput({
					required: false,
					maxLength: MAX_LABEL,
					...(b.label ? { value: b.label } : {}),
				}),
			}),
		],
		on: { t: "label" },
	});
}
