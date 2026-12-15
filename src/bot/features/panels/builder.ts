// `/panel`: a private builder for a message with buttons that give roles or open links.
// It shows the message as it will look. One role menu adds a button per role, named after
// it and with the server emoji of the same name, so twenty roles take one menu. "Write the
// text" sets the text on top, "Add a link" a link button; pressing a button in the preview
// opens its page (text, emoji, color, role or link, order, Remove). "Post in" picks the
// channel and Post posts it. Saved panels open from a menu in the builder.
//
// Apps → interpunct → Edit buttons on a posted message (posted-message.ts) opens the same
// builder, and Save changes the message in place; "Post a copy" posts it elsewhere too.
// The role buttons are GRANTROLE buttons (buttons.ts): a member presses once to get the
// role and again to take it off. What the builder shows is builder-view.ts.

import { humanList } from "../../../lib/text";
import { keysOf } from "../../../lib/safekeys";
import { logger } from "../../../observability/log";
import { backToSettings } from "../settings/back";
import {
	canManageRole,
	command,
	designGist,
	designLayout,
	fitsLimits,
	element,
	raw,
	readBox,
	reply,
	row,
	takeLinkRows,
	textBlock,
	type Command,
	type GuildCtx,
	type Response,
	type View,
	type InServer,
	type Update,
	manageServer,
} from "../../framework";
import {
	labelProblem,
	managesServer,
	MAX_LABEL,
	panelMessage,
	urlProblem,
	type PanelButton,
	type SavedPanel,
} from "./panel";
import { loadPanel, recentPanels } from "./storage";
import {
	MAX_BUTTONS,
	MAX_TEXT,
	MAX_EMOJIS,
	NONE,
	ROW_WIDTH,
	type Emoji,
	type State,
	type BuilderMsg,
	type SavedPanelRef,
	COLORS,
	MEMBER_PANEL,
	SERVER_PANEL,
	readSavedPanelValue,
} from "./builder-state";
import { render, textForm, linkForm, labelForm } from "./builder-view";
import {
	everyoneRole,
	type GuildId,
	type RoleId,
} from "../../../lib/snowflake";

const log = logger("panel builder");

/** "Minecraft" and "minecraft" match: lower case, letters and digits only. */
const bare = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

// ---------------------------------------------------------------- answering

export const warn = (text: string) =>
	reply(raw(text), { visibility: "private", tone: "warning" });

/** Why the presser can't put a button giving `id` on a message. */
function cantUse(ctx: GuildCtx, id: RoleId): string | undefined {
	const guildId = ctx.guild.id;
	const role = ctx.guilds.role(guildId, id);
	if (id === everyoneRole(guildId))
		return "@everyone can't be given with a button.";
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
	for (let i = 0; i < s.buttons.length; i += ROW_WIDTH)
		rows.push(s.buttons.slice(i, i + ROW_WIDTH));
	return { rows, ...(s.text && !s.design ? { content: s.text } : {}) };
};

/** The message to post, or why it can't be; `replacesFancy`: it edits a fancy message. */
function message(
	ctx: GuildCtx,
	s: State,
	{ replacesFancy = false }: { replacesFancy?: boolean } = {},
): { message: View } | { error: string } {
	if (!s.buttons.length && !s.text)
		return { error: "Add a button or write some text first." };
	const shown = panelMessage(ctx, saved(s), "send");
	if ("error" in shown || (!s.design && !replacesFancy)) return shown;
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

async function emojisOf(ctx: GuildCtx, guildId: GuildId): Promise<Emoji[]> {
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

export async function stateOf(
	ctx: GuildCtx,
	more: Partial<State> = {},
): Promise<State> {
	const guildId = ctx.guild.id;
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
		emojis: await emojisOf(ctx, guildId),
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
				? `${humanList(
						skipped.map((id) => `<@&${id}>`),
						"and",
					)} ${skipped.length === 1 ? "has a button" : "have buttons"} already.`
				: undefined,
		},
	};
}

/** Write the text: the form, then plain text or a design (its link buttons join the buttons). */
function setText(ctx: GuildCtx, s: State): Update<State, BuilderMsg> {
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
			note: mergedLinksNote(buttons.length, links.length),
		},
	};
}

/** What the builder says after the design's link buttons joined the panel's buttons. */
function mergedLinksNote(buttons: number, links: number): string | undefined {
	if (buttons > MAX_BUTTONS)
		return `Only ${MAX_BUTTONS} buttons fit: the design's last links were left out.`;
	if (links)
		return "The design's link buttons are with the other buttons now.";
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
): Promise<Update<State, BuilderMsg>> {
	const plain = { ...s, note: undefined };
	if (!s.posted) return {};
	const shown = message(ctx, s, { replacesFancy: !!s.posted.fancy });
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

/** Add a link button: the form first, then the button from its answers. */
function addLink(ctx: GuildCtx, s: State): Update<State, BuilderMsg> {
	const fields = ctx.input?.fields;
	if (!fields?.has("url")) return { modal: linkForm() };
	const label = ctx.input!.text("label").trim();
	const url = ctx.input!.text("url").trim();
	const bad = labelProblem(label) ?? urlProblem(url);
	if (bad) return { response: warn(bad) };
	return {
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

type PickedMsg = Extract<
	BuilderMsg,
	{ t: "label" | "url" | "emoji" | "color" | "role" | "move" | "remove" }
>;

/** The builder with a button's page open, for the changes to that button. */
type Picked = {
	ctx: GuildCtx;
	s: State;
	/** the picked button, if one is picked */
	b: PanelButton | undefined;
	/** the picked button with `next` merged into it (nothing when none is picked) */
	at: (next: Partial<PanelButton>) => Update<State, BuilderMsg>;
};

const needsTextOrEmoji = () => ({
	response: warn("A button needs text or an emoji."),
});

/** Its text: the form first, then the text from its answer. */
function editLabel({ ctx, b, at }: Picked): Update<State, BuilderMsg> {
	if (!b) return {};
	if (!ctx.input?.fields?.has("label")) return { modal: labelForm(b) };
	const label = ctx.input.text("label").trim();
	if (!label && !b.emoji) return needsTextOrEmoji();
	return at({ label });
}

/** A link button's URL: the form first, then the URL from its answer. */
function editUrl({ ctx, b, at }: Picked): Update<State, BuilderMsg> {
	if (b?.action.kind !== "link") return {};
	if (!ctx.input?.fields?.has("url")) return { modal: linkForm(b) };
	const url = ctx.input.text("url").trim();
	const bad = urlProblem(url);
	if (bad) return { response: warn(bad) };
	return at({ action: { kind: "link", url } });
}

/** Its emoji, or none (when it has text). */
function editEmoji(
	{ s, b, at }: Picked,
	msg: Extract<BuilderMsg, { t: "emoji" }>,
): Update<State, BuilderMsg> {
	if (!b) return {};
	const id = msg.values[0];
	if (id && id !== NONE) return at({ emoji: id });
	if (!b.label) return needsTextOrEmoji();
	const { emoji: _, ...rest } = b;
	return {
		state: {
			...s,
			buttons: s.buttons.map((x, i) => (i === s.pick ? rest : x)),
		},
	};
}

function editColor(
	{ at }: Picked,
	msg: Extract<BuilderMsg, { t: "color" }>,
): Update<State, BuilderMsg> {
	const c = COLORS.find((x) => x.value === msg.values[0]);
	return c ? at({ color: c.value }) : {};
}

/** A role button's role, if the presser may put it on a button. */
function editRole(
	{ ctx, b, at }: Picked,
	msg: Extract<BuilderMsg, { t: "role" }>,
): Update<State, BuilderMsg> {
	// the role menu's value
	const id = msg.values[0] as RoleId | undefined;
	if (!id || b?.action.kind !== "role") return {};
	const no = cantUse(ctx, id);
	if (no) return { response: warn(no) };
	const name = ctx.guilds.role(ctx.guild.id, id)?.name ?? "";
	return at({ action: { kind: "role", role_id: id, role_name: name } });
}

/** Swaps it with the button before or after it. */
function move(
	{ s }: Picked,
	msg: Extract<BuilderMsg, { t: "move" }>,
): Update<State, BuilderMsg> {
	if (s.pick === undefined) return {};
	const to = s.pick + msg.by;
	if (to < 0 || to >= s.buttons.length) return {};
	const buttons = [...s.buttons];
	[buttons[s.pick], buttons[to]] = [buttons[to]!, buttons[s.pick]!];
	return { state: { ...s, buttons, pick: to } };
}

function remove({ s }: Picked): Update<State, BuilderMsg> {
	if (s.pick === undefined) return {};
	return {
		state: {
			...s,
			note: undefined,
			buttons: s.buttons.filter((_, i) => i !== s.pick),
			pick: undefined,
		},
	};
}

const PICKED_EDITS: {
	[K in PickedMsg["t"]]: (
		p: Picked,
		msg: Extract<PickedMsg, { t: K }>,
	) => Update<State, BuilderMsg>;
} = {
	label: editLabel,
	url: editUrl,
	emoji: editEmoji,
	color: editColor,
	role: editRole,
	move,
	remove,
};

/** A change to the picked button: its label, link, emoji, color or role, its place, or removing it. */
function editPicked(
	ctx: GuildCtx,
	s: State,
	msg: PickedMsg,
): Update<State, BuilderMsg> {
	const b = s.pick === undefined ? undefined : s.buttons[s.pick];
	const at = (next: Partial<PanelButton>): Update<State, BuilderMsg> =>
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
	// each message goes to its own kind's change
	const edit = PICKED_EDITS[msg.t] as (
		p: Picked,
		msg: PickedMsg,
	) => Update<State, BuilderMsg>;
	return edit({ ctx, s, b, at }, msg);
}

export const panelBuilder = element<State, BuilderMsg, InServer>({
	kind: "PANEL_BUILD",
	home: (ctx) => stateOf(ctx),
	openedBy: { slash: "panel" },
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
				// the role menu's values
				return addRoles(ctx, plain, msg.values as RoleId[]);
			case "link":
				return addLink(ctx, plain);
			case "pick":
				return msg.i < s.buttons.length
					? { state: { ...plain, pick: msg.i } }
					: {};
			case "label":
			case "url":
			case "emoji":
			case "color":
			case "role":
			case "move":
			case "remove":
				return editPicked(ctx, s, msg);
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
		description:
			"Post a message with buttons that give members roles or open links, or change one you posted.",
		examples: [],
		noExamples: "The builder is interactive: see the guide above.",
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
export async function roleButtonsPage(ctx: GuildCtx): Promise<Response> {
	return panelBuilder.swapIn(ctx, await stateOf(ctx, { settings: true }));
}
