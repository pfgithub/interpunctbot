// What the /panel builder shows: the message as it will look, a button's page, and the
// forms it opens.

import { ChannelType } from "discord-api-types/v10";
import {
	fitsLimits,
	MAX_MENU_EMOJIS,
	NONE,
	typeEmojiOption,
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
	channelMention,
	concatText,
	mention,
	roleSelect,
	row,
	select,
	textBlock,
	textInput,
	userMarkdown,
	userPlain,
	type Catalog,
	type Ctx,
	type Layout,
	type Text,
} from "../../framework";
import {
	buttonStyle,
	MAX_LABEL,
	MAX_URL,
	urlProblem,
	type PanelButton,
} from "./stored-panel";
import {
	MAX_BUTTONS,
	MAX_TEXT,
	textProblem,
	type Emoji,
	type State,
	type BuilderMsg,
	COLORS,
	SERVER_PANEL,
	savedPanelValue,
	noteText,
	storedMarkdown,
	CHOOSER_OPTION,
	ONE_OPTION,
	hasRoleButtons,
} from "./builder-state";
import { plainOf } from "../../framework";
import { truncate } from "../../../lib/text";

const emojiText = (id: string | undefined, emojis: readonly Emoji[]) => {
	if (!id) return undefined;
	if (id.startsWith("<")) return id;
	const e = emojis.find((x) => x.id === id);
	return e ? `<:${e.name}:${id}>` : id;
};

// ---------------------------------------------------------------- rendering

/** What's wrong with a link button's URL; undefined for another button. */
const linkProblem = (t: Catalog, b: PanelButton) =>
	b.action.kind === "link" ? urlProblem(t, b.action.url ?? "") : undefined;

function previewButton(t: Catalog, b: PanelButton, i: number, s: State) {
	const emoji = emojiText(b.emoji, s.emojis);
	// a link that can't be opened is marked ⚠️
	const mark = linkProblem(t, b) ? "⚠️" : "🔗";
	return button<BuilderMsg>({
		label: userPlain(
			b.action.kind === "link" ? `${mark} ${b.label}` : b.label || "​",
		),
		...(emoji ? { emoji } : {}),
		style: b.action.kind === "link" ? "secondary" : buttonStyle(b.color),
		on: { t: "pick", i },
	});
}

export function render(s: State, ctx: Ctx) {
	if (s.pick !== undefined && s.buttons[s.pick])
		return renderButton(s, s.pick, ctx);
	// a message of many buttons leaves the options menu out, as Discord allows 40 parts
	const full = renderMessage(s, ctx, { options: true });
	return fitsLimits(full) ? full : renderMessage(s, ctx, { options: false });
}

/** The options menu: members pick one of the roles; a Choose roles button. */
function optionsRow(t: Catalog, s: State) {
	const v = t.panels.view;
	return row<BuilderMsg>(
		select<BuilderMsg>({
			placeholder: v.options,
			min: 0,
			max: 2,
			options: [
				{
					label: v.oneOption,
					description: v.oneOptionAbout,
					value: ONE_OPTION,
					default: !!s.one,
				},
				{
					label: v.chooserOption,
					description: v.chooserOptionAbout,
					value: CHOOSER_OPTION,
					default: s.buttons.some((b) => b.action.kind === "choose"),
				},
			],
			on: { t: "options", values: [] },
		}),
	);
}

/** A link to the posted message. */
const postedUrl = (ctx: Ctx, posted: NonNullable<State["posted"]>) =>
	`https://discord.com/channels/${ctx.guild?.id ?? "@me"}/${posted.channel}/${posted.message}`;

function renderMessage(
	s: State,
	ctx: Ctx,
	{ options }: { options: boolean },
): Layout<BuilderMsg> {
	const rows = [];
	for (let i = 0; i < s.buttons.length; i += MAX_ROW_BUTTONS)
		rows.push(
			row<BuilderMsg>(
				...s.buttons
					.slice(i, i + MAX_ROW_BUTTONS)
					.map((b, j) => previewButton(ctx.t, b, i + j, s)),
			),
		);
	const room = MAX_BUTTONS - s.buttons.length;
	const v = ctx.t.panels.view;
	const where = s.posted
		? v.postedIn(channelMention(s.posted.channel))
		: s.one
			? v.howItWorksOne
			: v.howItWorks;
	const bad = textProblem(ctx.t, s);
	return layout<BuilderMsg>([
		...(s.settings
			? [settingsBackRow<BuilderMsg>(ctx.t, { t: "settings" })]
			: []),
		// the heading above the preview, as every settings page has it
		textBlock(v.heading(where, s.buttons.length > 0)),
		container<BuilderMsg>({ accent: s.posted ? ACCENT.on : undefined }, [
			textBlock(
				s.design
					? v.design(userMarkdown(s.text))
					: s.text
						? // text kept as typed can be longer than a message holds
							userMarkdown(truncate(s.text, MAX_TEXT))
						: v.noText,
			),
			...(bad ? [textBlock(warned(bad))] : []),
			...rows,
			...(s.note
				? [
						textBlock(
							concatText(storedMarkdown("-# "), noteText(s.note)),
						),
					]
				: []),
		]),
		row<BuilderMsg>(
			button({ label: v.writeText, emoji: "✏️", on: { t: "text" } }),
			button({
				label: v.addLink,
				emoji: "🔗",
				disabled: room <= 0,
				on: { t: "link" },
			}),
		),
		...(room > 0
			? [
					row<BuilderMsg>(
						roleSelect<BuilderMsg>({
							placeholder: v.addRoles,
							min: 1,
							max: Math.min(room, MAX_SELECT_OPTIONS),
							on: { t: "roles", values: [] },
						}),
					),
				]
			: []),
		...(options && hasRoleButtons(s) ? [optionsRow(ctx.t, s)] : []),
		...(s.saved.length && !s.buttons.length && !s.posted
			? [
					row<BuilderMsg>(
						select<BuilderMsg>({
							placeholder: v.openSaved,
							options: s.saved
								.slice(0, MAX_SELECT_OPTIONS)
								.map((p) => ({
									label: userPlain(
										p.name.slice(0, MAX_SELECT_OPTION_TEXT),
									),
									value: savedPanelValue(p).slice(
										0,
										MAX_SELECT_OPTION_TEXT,
									),
									description:
										p.owner === SERVER_PANEL
											? v.serversPanel
											: v.yoursPanel,
								})),
							on: { t: "open", values: [] },
						}),
					),
				]
			: []),
		row<BuilderMsg>(
			channelSelect<BuilderMsg>({
				placeholder: s.posted ? v.postCopyIn : v.postIn,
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
							label: v.save,
							style: "primary",
							on: { t: "save" },
						}),
						button<BuilderMsg>({
							label: v.postCopy,
							on: { t: "copy" },
						}),
						button<BuilderMsg>({
							label: v.goToMessage,
							url: postedUrl(ctx, s.posted),
						}),
					]
				: [
						button<BuilderMsg>({
							label: v.post,
							style: "primary",
							disabled: !s.buttons.length && !s.text,
							on: { t: "post" },
						}),
					]),
		),
	]);
}

function sentence(t: Catalog, b: PanelButton, one: boolean): Text {
	const v = t.panels.view;
	switch (b.action.kind) {
		case "role":
			return b.action.role_id
				? (one ? v.givesOne : v.gives)(
						mention({ role: b.action.role_id, ping: false }),
					)
				: v.chooseRole;
		case "choose":
			return v.opensChooser;
		case "link":
			// the link as its maker typed it
			return b.action.url
				? v.opens(userMarkdown(b.action.url))
				: v.opensLink;
		case "nothing":
			return v.doesNothing;
		default:
			return v.doesOther;
	}
}

/** A problem under what it's about: small, marked ⚠️. */
const warned = (problem: Text) => concatText(storedMarkdown("-# ⚠️ "), problem);

function renderButton(s: State, i: number, ctx: Ctx) {
	const v = ctx.t.panels.view;
	const b = s.buttons[i]!;
	const bad = linkProblem(ctx.t, b);
	return layout<BuilderMsg>([
		container<BuilderMsg>({}, [
			textBlock(
				v.buttonPage(
					i + 1,
					s.buttons.length,
					sentence(ctx.t, b, !!s.one),
				),
			),
			...(bad ? [textBlock(warned(bad))] : []),
			row<BuilderMsg>(previewButton(ctx.t, b, i, s)),
		]),
		row<BuilderMsg>(
			button({ label: v.changeText, on: { t: "label" } }),
			...(b.action.kind === "link"
				? [
						button<BuilderMsg>({
							label: v.changeLink,
							on: { t: "url" },
						}),
					]
				: []),
		),
		row<BuilderMsg>(emojiSelect(ctx, s, b)),
		...(b.action.kind === "link"
			? []
			: [
					row<BuilderMsg>(
						select<BuilderMsg>({
							placeholder: v.color,
							options: COLORS.map((c) => ({
								label: v.colors[c],
								value: c,
								default: c === b.color,
							})),
							on: { t: "color", values: [] },
						}),
					),
				]),
		...(b.action.kind === "role"
			? [
					row<BuilderMsg>(
						roleSelect<BuilderMsg>({
							placeholder: v.roleItGives,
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
				label: v.earlier,
				emoji: "◀️",
				disabled: i === 0,
				on: { t: "move", by: -1 },
			}),
			button({
				label: v.later,
				emoji: "▶️",
				disabled: i === s.buttons.length - 1,
				on: { t: "move", by: 1 },
			}),
			button({ label: v.remove, style: "danger", on: { t: "remove" } }),
			button({ label: v.done, style: "primary", on: { t: "done" } }),
		),
	]);
}

/**
 * A button's emoji: the server's emojis the builder lists (the button's own first when
 * they don't include it), and "Type an emoji…" for any other.
 */
function emojiSelect(ctx: Ctx, s: State, b: PanelButton) {
	const t = ctx.t;
	const v = t.panels.view;
	const nameOf = (id: string) =>
		(ctx.guild && ctx.guilds.emoji(ctx.guild.id, id)?.name) ?? "emoji";
	const own =
		b.emoji !== undefined && !s.emojis.some((e) => e.id === b.emoji)
			? [b.emoji]
			: [];
	return select<BuilderMsg>({
		placeholder: v.noEmoji,
		options: [
			{ label: v.noEmoji, value: NONE, default: !b.emoji },
			...own.map((emoji) => ({
				// a unicode emoji as it is, a custom one by its name
				label: userPlain(
					/^\d+$/.test(emoji) ? `:${nameOf(emoji)}:` : emoji,
				),
				value: emoji,
				emoji,
				default: true,
			})),
			...s.emojis.slice(0, MAX_MENU_EMOJIS - own.length).map((e) => ({
				label: userPlain(e.name),
				value: e.id,
				emoji: `<:${e.name}:${e.id}>`,
				default: b.emoji === e.id,
			})),
			typeEmojiOption(t, s.unlisted ?? 0),
		],
		on: { t: "emoji", values: [] },
	});
}

// ---------------------------------------------------------------- forms

export function textForm(t: Catalog, s: State) {
	const v = t.panels.view;
	const value = boxValue(s.text, s.design);
	return modal<BuilderMsg>({
		title: v.textTitle,
		items: [
			labelled({
				label: v.text,
				description: v.textAbout,
				key: "text",
				input: textInput({
					style: "paragraph",
					required: false,
					maxLength: MAX_MODAL_TEXT,
					placeholder: v.exampleText,
					...(value ? { value } : {}),
				}),
			}),
			modalText(
				designHint(t, plainOf(s.text || v.exampleText), s.design, [
					"buttons",
				]),
			),
		],
		on: { t: "text" },
	});
}

export function linkForm(t: Catalog, b?: PanelButton) {
	const v = t.panels.view;
	const url = b?.action.kind === "link" ? b.action.url : undefined;
	return modal<BuilderMsg>({
		title: b ? v.linkTitle : v.newLinkTitle,
		items: [
			...(b
				? []
				: [
						labelled({
							label: v.text,
							key: "label",
							input: textInput({
								maxLength: MAX_LABEL,
								placeholder: v.labelSample,
							}),
						}),
					]),
			labelled({
				label: v.link,
				key: "url",
				input: textInput({
					maxLength: MAX_URL,
					placeholder: v.linkSample,
					// a stored panel's address can be longer than the field, which Discord would refuse the form for
					...(url && url.length <= MAX_URL ? { value: url } : {}),
				}),
			}),
		],
		on: { t: b ? "url" : "link" },
	});
}

export function labelForm(t: Catalog, b: PanelButton) {
	const v = t.panels.view;
	return modal<BuilderMsg>({
		title: v.labelTitle,
		items: [
			labelled({
				label: v.text,
				description: v.labelAbout,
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
