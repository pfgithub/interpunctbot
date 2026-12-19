// `/rolebuttons`: a private builder for a message with buttons that give roles or open links.
// It shows the message as it will look. One role menu adds a button per role, named after
// it and with the server emoji of the same name, so twenty roles take one menu. "Write the
// text" sets the text on top, "Add a link" a link button; pressing a button in the preview
// opens its page (text, emoji, color, role or link, order, Remove). An options menu makes
// members pick one of the roles (a role button takes off the others) and adds a "Choose
// roles" button (a private menu of the roles: role-picker.ts). "Post in" picks the channel
// and Post posts it; the builder then links to the posted message. Saved panels open from
// a menu in the builder.
//
// Apps → interpunct → Edit buttons on a posted message (posted-message.ts) opens the same
// builder, and Save changes the message in place; "Post a copy" posts it elsewhere too.
// The role buttons are GRANTROLE buttons (buttons.ts): a member presses once to get the
// role and again to take it off. What the builder shows is builder-view.ts.

import { keysOf } from "../../../lib/safekeys";
import { logger } from "../../../observability/log";
import { openSettings } from "../settings";
import {
	bareName,
	plainOf,
	serverEmojis,
	unlistedEmojis,
	type SettingsArea,
	command,
	type Command,
	designGist,
	designLayout,
	element,
	fitsLimits,
	type GuildCtx,
	type InServer,
	manageServer,
	mention,
	channelMention,
	readBox,
	type Response,
	row,
	takeLinkRows,
	textBlock,
	type Text,
	type TextNode,
	type Update,
	type View,
	userMarkdown,
	warning,
	MAX_ROW_BUTTONS,
} from "../../framework";
import {
	managesServer,
	MAX_LABEL,
	panelMessage,
	urlProblem,
	type PanelButton,
	type SavedPanel,
} from "./stored-panel";
import { loadPanel, recentPanels } from "./storage";
import {
	MAX_BUTTONS,
	textProblem,
	type Emoji,
	type State,
	type BuilderMsg,
	type SavedPanelRef,
	MEMBER_PANEL,
	SERVER_PANEL,
	readSavedPanelValue,
	CHOOSER_OPTION,
	ONE_OPTION,
} from "./builder-state";
import { render, textForm, linkForm } from "./builder-view";
import { cantUse, editPicked } from "./builder-edits";
import { type RoleId } from "../../../lib/snowflake";

const log = logger("panel builder");

// ---------------------------------------------------------------- answering

const saved = (s: State): SavedPanel => {
	const rows: PanelButton[][] = [];
	for (let i = 0; i < s.buttons.length; i += MAX_ROW_BUTTONS)
		rows.push(s.buttons.slice(i, i + MAX_ROW_BUTTONS));
	return {
		rows,
		...(s.text && !s.design ? { content: s.text } : {}),
		...(s.one ? { one: true as const } : {}),
	};
};

/** The message to post, or why it can't be; `replacesFancy`: it edits a fancy message. */
function message(
	ctx: GuildCtx,
	s: State,
	{ replacesFancy = false }: { replacesFancy?: boolean } = {},
): { message: View } | { error: Text } {
	if (!s.buttons.length && !s.text)
		return { error: ctx.t.panels.builder.nothingYet };
	const bad = textProblem(ctx.t, s);
	if (bad) return { error: ctx.t.panels.builder.textProblem(bad) };
	const shown = panelMessage(ctx, saved(s), "send");
	if ("error" in shown || (!s.design && !replacesFancy)) return shown;
	// the buttons where the design's Role buttons block is (else under it); a fancy message
	// can't go back to plain: its text in a layout
	const rows = (shown.message.rows ?? []).map((r) => row(...r));
	const view: View = s.design
		? designLayout(s.design, userMarkdown, { buttons: rows })
		: {
				layout: [
					...(s.text ? [textBlock(userMarkdown(s.text))] : []),
					...rows,
				],
			};
	if (!fitsLimits(view)) return { error: ctx.t.panels.builder.tooManyParts };
	return { message: view };
}

/** The server's emojis as the state keeps them (without whether they're animated). */
function emojisOf(ctx: GuildCtx): Emoji[] {
	return serverEmojis(ctx).map(({ id, name }) => ({ id, name }));
}

export async function stateOf(
	ctx: GuildCtx,
	more: Partial<State> = {},
): Promise<State> {
	const guildId = ctx.guild.id;
	const unlisted = unlistedEmojis(ctx);
	// the builder opens without the saved panels' menu if they can't be read
	const listed = async (owner: SavedPanelRef["owner"], id: string) =>
		(
			await recentPanels(id).catch((e: unknown) => {
				log.warn("loading saved panels failed", {
					guild: guildId,
					err: e,
				});
				return [];
			})
		).map((p) => ({ owner, name: p.name }));
	return {
		text: "",
		buttons: [],
		channel: ctx.channelId,
		emojis: emojisOf(ctx),
		...(unlisted ? { unlisted } : {}),
		saved: [
			...(await listed(SERVER_PANEL, guildId)),
			...(await listed(MEMBER_PANEL, ctx.user.id)),
		],
		...more,
	};
}

/** Each role becomes a button named after it, with the server emoji of the same name. */
function addRoles(ctx: GuildCtx, s: State, ids: RoleId[]) {
	const guildId = ctx.guild.id;
	for (const id of ids) {
		const no = cantUse(ctx, id);
		if (no) return { response: warning(no) };
	}
	const has = new Set(
		s.buttons.flatMap((b) =>
			b.action.kind === "role" && b.action.role_id
				? [b.action.role_id]
				: [],
		),
	);
	const fresh = ids.filter((id) => !has.has(id));
	// every emoji of the server, not only the ones the emoji menu lists
	const emojis = ctx.guilds.emojis(guildId);
	const added: PanelButton[] = fresh.map((id) => {
		const name = ctx.guilds.role(guildId, id)?.name ?? "";
		const emoji = emojis.find((e) => bareName(e.name) === bareName(name));
		return {
			color: "secondary",
			label: name.slice(0, MAX_LABEL),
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
				? ctx.t.panels.builder.haveButtons(
						skipped.map((id) => mention({ role: id, ping: false })),
					).node
				: undefined,
		},
	};
}

/**
 * Write the text: the form, then plain text or a design (its link buttons join the
 * buttons). Text that can't be posted is kept as typed, with a warning saying why.
 */
function setText(ctx: GuildCtx, s: State): Update<State, BuilderMsg> {
	const plain = { ...s, note: undefined };
	if (!ctx.input?.fields.has("text")) return { modal: textForm(ctx.t, s) };
	const typed = ctx.input.text("text").trim();
	const box = readBox(ctx.t, typed, (t) => t, ["buttons"]);
	if ("problem" in box || !box.design) {
		const state = {
			...plain,
			text: "problem" in box ? typed : box.text,
			design: undefined,
		};
		const bad = textProblem(ctx.t, state);
		return bad
			? {
					state,
					response: warning(ctx.t.panels.builder.textProblem(bad)),
				}
			: { state };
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
			note: mergedLinksNote(ctx, buttons.length, links.length),
		},
	};
}

/** What the builder says after the design's link buttons joined the panel's buttons. */
function mergedLinksNote(
	ctx: GuildCtx,
	buttons: number,
	links: number,
): TextNode | undefined {
	if (buttons > MAX_BUTTONS)
		return ctx.t.panels.builder.onlyFit(MAX_BUTTONS).node;
	if (links) return ctx.t.panels.builder.linksJoined.node;
	return undefined;
}

/** A saved panel of the old editor (its select value, savedPanelValue), opened in the builder. */
async function openSaved(
	ctx: GuildCtx,
	s: State,
	value: string | undefined,
): Promise<Update<State, BuilderMsg>> {
	const plain = { ...s, note: undefined };
	const picked = readSavedPanelValue(value ?? "");
	if (!picked) return {};
	if (picked.owner === SERVER_PANEL && !(await managesServer(ctx))) return {};
	const found = await loadPanel(
		picked.owner === SERVER_PANEL ? ctx.guild.id : ctx.user.id,
		picked.name,
	);
	if (!found) return { response: warning(ctx.t.panels.builder.panelDeleted) };
	return {
		state: {
			...plain,
			text: found.panel.content ?? "",
			design: undefined,
			buttons: found.panel.rows.flat().slice(0, MAX_BUTTONS),
		},
	};
}

/**
 * The options menu: members pick one of the roles, and a Choose roles button (added at the
 * end, or taken off).
 */
function setOptions(
	ctx: GuildCtx,
	s: State,
	values: readonly string[],
): Update<State, BuilderMsg> {
	const chooser = values.includes(CHOOSER_OPTION);
	const has = s.buttons.some((b) => b.action.kind === "choose");
	const buttons =
		chooser && !has
			? [
					...s.buttons,
					{
						color: "primary",
						// posted for everyone: in the server's words
						label: plainOf(
							ctx.guildT.panels.view.chooseRolesButton,
						),
						action: { kind: "choose" },
					} satisfies PanelButton,
				]
			: !chooser && has
				? s.buttons.filter((b) => b.action.kind !== "choose")
				: s.buttons;
	if (buttons.length > MAX_BUTTONS)
		return {
			response: warning(
				ctx.t.panels.builder.noRoomForChooser(MAX_BUTTONS),
			),
		};
	const { one: _, ...rest } = s;
	return {
		state: {
			...rest,
			...(values.includes(ONE_OPTION) ? { one: true as const } : {}),
			buttons,
		},
	};
}

/**
 * Post the message in the chosen channel: as the message the builder then edits, or
 * (`as: "copy"`) as a copy, leaving the one it edits as it is.
 */
async function post(
	ctx: GuildCtx,
	s: State,
	as: "message" | "copy",
): Promise<Update<State, BuilderMsg>> {
	const copy = as === "copy";
	const plain = { ...s, note: undefined };
	const shown = message(ctx, s);
	if ("error" in shown) return { response: warning(shown.error) };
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
			note: copy
				? ctx.t.panels.builder.postedCopy(channelMention(s.channel))
						.node
				: undefined,
		},
	};
}

/** Save: edit the posted message in place. */
async function saveInPlace(
	ctx: GuildCtx,
	s: State,
): Promise<Update<State, BuilderMsg>> {
	const plain = { ...s, note: undefined };
	if (!s.posted) return {};
	const shown = message(ctx, s, { replacesFancy: !!s.posted.fancy });
	if ("error" in shown) return { response: warning(shown.error) };
	await ctx.discord.edit(s.posted.channel, s.posted.message, shown.message);
	return {
		state: {
			...plain,
			posted: {
				...s.posted,
				...(s.design || s.posted.fancy ? { fancy: true as const } : {}),
			},
			note: ctx.t.panels.builder.saved.node,
		},
	};
}

/** Add a link button: the form first, then the button from its answers. */
function addLink(ctx: GuildCtx, s: State): Update<State, BuilderMsg> {
	const fields = ctx.input?.fields;
	if (!fields?.has("url")) return { modal: linkForm(ctx.t) };
	const label = ctx.input!.text("label").trim();
	const url = ctx.input!.text("url").trim();
	// the form caps the label's length; a URL that can't be opened is kept as typed
	const bad = urlProblem(ctx.t, url);
	return {
		...(bad
			? { response: warning(ctx.t.panels.builder.linkProblem(bad)) }
			: {}),
		state: {
			...s,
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

export const panelBuilder = element<State, BuilderMsg, InServer>({
	kind: "PANEL_BUILD",
	home: (ctx) => stateOf(ctx),
	openedBy: { slash: "rolebuttons", text: "rolebuttons" },
	requires: manageServer,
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
		const t = keysOf(TAG).find((k) => TAG[k] === tag);
		if (!t) return undefined;
		return WITH_VALUES.has(t) ? { t, values } : ({ t } as BuilderMsg);
	},
	render,
	async update(s, msg, ctx) {
		const plain = { ...s, note: undefined };
		switch (msg.t) {
			case "text":
				return setText(ctx, s);
			case "roles":
				return addRoles(ctx, plain, ctx.input?.roles() ?? []);
			case "link":
				return addLink(ctx, plain);
			case "pick":
				return msg.i < s.buttons.length
					? { state: { ...plain, pick: msg.i } }
					: {};
			case "label":
			case "url":
			case "emoji":
			case "typedEmoji":
			case "color":
			case "role":
			case "move":
			case "remove":
				return editPicked(ctx, s, msg);
			case "done":
				return { state: { ...plain, pick: undefined } };
			case "settings":
				return { response: await openSettings(ctx) };
			case "channel": {
				const channel = ctx.input?.channels()[0];
				return channel ? { state: { ...plain, channel } } : {};
			}
			case "open":
				return await openSaved(ctx, s, msg.values[0]);
			case "options":
				return setOptions(ctx, plain, msg.values);
			case "post":
			case "copy":
				return await post(
					ctx,
					s,
					msg.t === "copy" ? "copy" : "message",
				);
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
	options: "z",
	typedEmoji: "k",
} as const;
const WITH_VALUES: ReadonlySet<string> = new Set([
	"roles",
	"emoji",
	"color",
	"role",
	"channel",
	"open",
	"options",
]);

export const roleButtonsCommand: Command = command({
	name: "rolebuttons",
	docs: {
		path: "/help/buttons/panel",
		description: (t) => t.panels.builder.description,
		examples: [],
	},
	args: {},
	requires: manageServer,
	async run(ctx) {
		return panelBuilder.create(ctx, await stateOf(ctx), {
			visibility: "private",
		});
	},
});

/** /settings: a new role buttons message, in place of the pressed message. */
async function roleButtonsPage(ctx: GuildCtx): Promise<Response> {
	return panelBuilder.swapIn(ctx, await stateOf(ctx, { settings: true }));
}

/** Its part of /settings. */
export const roleButtonsArea: SettingsArea = {
	id: "rolebuttons",
	tag: "b",
	icon: "🔘",
	name: (t) => t.panels.builder.areaName,
	about: (t) => t.panels.builder.areaAbout,
	order: 80,
	open: roleButtonsPage,
};
