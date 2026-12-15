// `/quickrank` opens a private panel of the server's ranks.
//
// Each rank is a card: its role, the names typed after /rank, its emoji, its time and the
// ranks it also gives, with an Edit button; a line under it says when inter·punct can't
// give the role. "Add a rank" and Edit open the same page: the role, a menu of the
// server's own emojis, a time menu (or Custom… to type one), an "also gives" role menu and
// a form for the names. Under them the rank reads as a sentence. Who may give ranks is a
// role menu on the panel itself.
//
// Giving a rank is in give.ts (Apps → interpunct on the member's message) and reactions.ts.

import { humanList, plural } from "../../../lib/text";
import { backToSettings } from "../settings/back";
import { durationFormat } from "../../../lib/duration-format";
import { isPrototypeKey } from "../../../lib/safekeys";
import {
	ACCENT,
	button,
	canManageRole,
	code,
	command,
	type Command,
	container,
	durationFromText,
	element,
	type GuildCtx,
	type InServer,
	labelled,
	layout,
	manageServer,
	modal,
	raw,
	reply,
	type Response,
	roleSelect,
	row,
	section,
	select,
	separator,
	textBlock,
	textInput,
	type Update,
	warning,
} from "../../framework";
import {
	rankRoleIds,
	ranksOf,
	removeRank,
	roleMentions,
	saveRank,
	withAlsoGiven,
	type Rank,
} from "./ranks";
import { loadEmoji } from "./emojis";
import { customEmojiMarkup } from "../../../lib/emoji-markup";
import { loadQuickrankConfig, updateQuickrankConfig } from "./storage";
import {
	absent,
	arrayOf,
	boolean,
	number,
	object,
	oneOf,
	snowflake,
	string,
	type Infer,
} from "../../../db/stored-json";
import { everyoneRole, type RoleId } from "../../../lib/snowflake";

// The panel's stored state (its elements row), read through STATE: the list of ranks, or
// a rank's page, whose draft is a new rank or a change to one (`editing`, the rank it
// changes). Rows stored before have the same form.
const RANK_FIELDS = {
	role: snowflake.role,
	names: arrayOf(string),
	gives: arrayOf(snowflake.role),
};
const RANK_OPTIONAL = { emoji: string, time: number };
const CHANGED_RANK = object(
	{ ...RANK_FIELDS, editing: snowflake.role },
	RANK_OPTIONAL,
);
/** a new rank: its role is still to pick */
const NEW_RANK = object(RANK_FIELDS, RANK_OPTIONAL);
const DRAFT = oneOf(CHANGED_RANK, NEW_RANK);
type Draft = Infer<typeof DRAFT>;
const isChange = (d: Draft): d is Infer<typeof CHANGED_RANK> => "editing" in d;
/** The role of a new rank's draft before one is chosen: no role, a sentinel. */
const NO_ROLE = "" as RoleId;

/** The rank a draft changes; undefined for a new rank. */
const editing = (d: Draft): RoleId | undefined =>
	isChange(d) ? d.editing : undefined;

const EMOJI = object({ id: string, name: string }, { animated: boolean });
type Emoji = Infer<typeof EMOJI>;

const LIST_FIELDS = { ranks: arrayOf(object(RANK_FIELDS, RANK_OPTIONAL)) };
const LIST_OPTIONAL = {
	managerRole: snowflake.role,
	/** the server's custom emojis (their names, and the rank page's emoji menu) */
	emojis: arrayOf(EMOJI),
};
/** a rank's page */
const RANK_PAGE = object({ ...LIST_FIELDS, draft: DRAFT }, LIST_OPTIONAL);
/** the list: a draft that doesn't fit isn't read as the list */
const LIST = object(LIST_FIELDS, { ...LIST_OPTIONAL, draft: absent });
const STATE = oneOf(RANK_PAGE, LIST);
type State = Infer<typeof STATE>;
const isRankPage = (s: State): s is Infer<typeof RANK_PAGE> => "draft" in s;
/** The draft of a rank's page; undefined on the list. */
const draftOf = (state: State): Draft | undefined =>
	isRankPage(state) ? state.draft : undefined;

type Part = "role" | "emoji" | "time" | "gives";

type PanelPress =
	| { t: "settings" }
	| { t: "new" }
	| { t: "edit"; role: RoleId }
	| { t: "cancel" }
	| { t: "save" }
	| { t: "delete"; role: RoleId }
	| { t: "manager" }
	| { t: "set"; part: Part; values: string[] }
	| { t: "names" }
	| { t: "custom" }
	| { t: "many" };

const MINUTE = 60_000;
const TIMES = [5, 10, 15, 20, 30, 60].map((m) => m * MINUTE);
const NONE = "none";
const CUSTOM = "custom";
/** the emoji menu: 24 emojis and "No emoji" (Discord's limit is 25 options) */
const MAX_EMOJIS = 24;

/** User text in code style (the framework's code), as markdown. */
const inline = (s: string) => code(s).markdown;

/** A custom emoji by its id, with its name where the panel has it. */
const emojiText = (id: string, emojis: readonly Emoji[] = []) =>
	customEmojiMarkup(emojis.find((e) => e.id === id) ?? { id, name: "emoji" });
const under = (ms: number) => `under ${durationFormat(ms)}`;

/** What can't work about a rank: inter·punct can't give its role, or a role it gives. */
function rankProblem(ctx: GuildCtx, r: Rank): string | undefined {
	const guildId = ctx.guild.id;
	for (const id of [r.role, ...r.gives]) {
		if (!ctx.guilds.role(guildId, id))
			return "⚠️ One of its roles was deleted: Edit it to choose another.";
		const can = canManageRole(ctx, id, "bot");
		if (can === "permission")
			return "⚠️ I need the **Manage Roles** permission to give ranks. Give it to my role in Server Settings → Roles.";
		if (can === "position")
			return `⚠️ I can't give <@&${id}>: it isn't below my highest role. Drag my role above it in Server Settings → Roles.`;
	}
	return undefined;
}

// ---------------------------------------------------------------- the list

function card(ctx: GuildCtx, r: Rank, emojis: readonly Emoji[]) {
	const ways = [
		...(r.emoji ? [emojiText(r.emoji, emojis)] : []),
		...r.names.map(inline),
		...(r.time !== undefined ? [under(r.time)] : []),
	];
	const lines = [
		`<@&${r.role}>${ways.length ? " · " + ways.join(" · ") : ""}`,
		...(r.gives.length
			? [`-# Also gives ${humanList(roleMentions(r.gives), "and")}`]
			: []),
	];
	const trouble = rankProblem(ctx, r);
	return [
		section<PanelPress>(
			[raw(lines.join("\n"))],
			button({ label: "Edit", on: { t: "edit", role: r.role } }),
		),
		...(trouble ? [textBlock(raw(trouble))] : []),
	];
}

function renderList(state: State, ctx: GuildCtx) {
	const n = state.ranks.length;
	const broken = state.ranks.some((r) => rankProblem(ctx, r));
	return layout<PanelPress>([
		row<PanelPress>(
			button({ label: "‹ All settings", on: { t: "settings" } }),
		),
		container<PanelPress>(
			{ accent: broken ? ACCENT.warning : n ? ACCENT.on : undefined },
			[
				textBlock(
					raw(
						`## 🏅 Quickrank\n-# ${n ? `${n} ${plural(n, "rank")}` : "No ranks yet"}`,
					),
				),
				...(n
					? state.ranks.flatMap((r) =>
							card(ctx, r, state.emojis ?? []),
						)
					: [
							textBlock(
								raw(
									"A rank is a role your moderators give in two clicks, like a speedrun time or a verified tag. It can give other roles with it.",
								),
							),
						]),
			],
		),
		container<PanelPress>({}, [
			textBlock(
				raw(
					"**Who can give ranks**\n-# Members with Manage Roles, the ranks below their highest role. Members with this role, every rank:",
				),
			),
			row<PanelPress>(
				roleSelect<PanelPress>({
					placeholder: "Only members with Manage Roles",
					min: 0,
					max: 1,
					defaults: state.managerRole ? [state.managerRole] : [],
					on: { t: "manager" },
				}),
			),
			separator(),
			textBlock(
				raw(
					"-# To give a rank: react to the member's message with its emoji, then ✅. Or right-click (or long-press) the message → **Apps** → **interpunct** → the rank. Or `/rank`.",
				),
			),
		]),
		row<PanelPress>(
			button({
				label: "Add a rank",
				emoji: "➕",
				style: "primary",
				on: { t: "new" },
			}),
		),
		container<PanelPress>({}, [
			textBlock(
				raw(
					"**Add many ranks at once**\n-# Each role becomes a rank named after it, with the server emoji of the same name if there is one. Edit them after for a time or what they also give.",
				),
			),
			row<PanelPress>(
				roleSelect<PanelPress>({
					placeholder: "Choose roles",
					min: 1,
					max: 25,
					on: { t: "many" },
				}),
			),
		]),
	]);
}

// ---------------------------------------------------------------- the rank page

/** The rank as a sentence: what it gives and every way to give it. */
function sentence(d: Draft, emojis: readonly Emoji[]): string {
	if (!d.role) return "Choose the role this rank gives.";
	const gives = d.gives.length
		? `<@&${d.role}>, and with it ${humanList(roleMentions(d.gives), "and")}`
		: `<@&${d.role}>`;
	const ways = [
		"from the member's message (**Apps** → **interpunct**)",
		...(d.emoji ? [`by reacting with ${emojiText(d.emoji, emojis)}`] : []),
		...(d.names.length
			? [`with \`/rank\` and ${humanList(d.names.map(inline), "and")}`]
			: []),
		...(d.time !== undefined ? [`for a time ${under(d.time)}`] : []),
	];
	return `This rank gives ${gives}.\nModerators give it ${humanList(ways, "and")}.`;
}

/** The rank's role, and the roles it also gives. */
function roleParts(d: Draft) {
	return [
		textBlock(raw("**Role**\n-# The role this rank gives.")),
		row<PanelPress>(
			roleSelect<PanelPress>({
				placeholder: "Choose a role",
				defaults: d.role ? [d.role] : [],
				on: { t: "set", part: "role", values: [] },
			}),
		),
		textBlock(
			raw(
				"**Also gives**\n-# Lower ranks that come with it: SUB-10 also gives SUB-15 and SUB-20.",
			),
		),
		row<PanelPress>(
			roleSelect<PanelPress>({
				placeholder: "Nothing else",
				min: 0,
				max: 10,
				defaults: d.gives,
				on: { t: "set", part: "gives", values: [] },
			}),
		),
	];
}

/** The rank's emoji: a menu of the server's own emojis. */
function emojiPart(d: Draft, emojis: readonly Emoji[]) {
	return [
		textBlock(
			raw(
				"**Emoji**\n-# React with it on a member's message, then click ✅.",
			),
		),
		row<PanelPress>(
			select<PanelPress>({
				placeholder: emojis.length
					? "No emoji"
					: "This server has no custom emojis",
				disabled: !emojis.length,
				options: [
					{
						label: "No emoji",
						value: NONE,
						default: d.emoji === undefined,
					},
					...emojis.map((e) => ({
						label: `:${e.name}:`,
						value: e.id,
						emoji: e.id,
						default: e.id === d.emoji,
					})),
				],
				on: { t: "set", part: "emoji", values: [] },
			}),
		),
	];
}

/** The rank's time: a menu, or Custom… to type one. */
function timePart(d: Draft) {
	const times =
		d.time === undefined || TIMES.includes(d.time)
			? TIMES
			: [...TIMES, d.time].sort((a, b) => a - b);
	return [
		textBlock(
			raw(
				"**Time**\n-# For timed ranks: a time under this gives the rank.",
			),
		),
		row<PanelPress>(
			select<PanelPress>({
				placeholder: "No time",
				options: [
					{
						label: "No time",
						value: NONE,
						default: d.time === undefined,
					},
					...times.map((t) => ({
						label: `Under ${durationFormat(t)}`,
						value: String(t),
						default: t === d.time,
					})),
					{
						label: "Custom…",
						description: "Type a time, like 7m 30s",
						value: CUSTOM,
					},
				],
				on: { t: "set", part: "time", values: [] },
			}),
		),
	];
}

function renderDraft(d: Draft, state: State, ctx: GuildCtx) {
	const changes = editing(d);
	const emojis = state.emojis ?? [];
	const trouble = d.role ? rankProblem(ctx, d) : undefined;
	return layout<PanelPress>([
		row<PanelPress>(
			button({ label: "‹ Cancel", on: { t: "cancel" } }),
			...(changes === undefined
				? []
				: [
						button<PanelPress>({
							label: "Delete this rank",
							style: "danger",
							on: { t: "delete", role: changes },
						}),
					]),
		),
		textBlock(
			raw(
				changes === undefined
					? "## New rank"
					: `## Change <@&${changes}>`,
			),
		),
		container<PanelPress>({}, [
			...roleParts(d),
			...emojiPart(d, emojis),
			...timePart(d),
			section<PanelPress>(
				[
					raw(
						`**Names** · ${d.names.length ? d.names.map(inline).join(", ") : "none"}\n-# Typed after \`/rank\`, like \`/rank @member sub-10\`.`,
					),
				],
				button({ label: "Change", on: { t: "names" } }),
			),
		]),
		container<PanelPress>(
			{
				accent: trouble
					? ACCENT.warning
					: d.role
						? ACCENT.on
						: undefined,
			},
			[
				textBlock(raw(sentence(d, emojis))),
				...(trouble ? [textBlock(raw(trouble))] : []),
			],
		),
		row<PanelPress>(
			button({
				label: changes === undefined ? "Add the rank" : "Save changes",
				style: "success",
				disabled: !d.role,
				on: { t: "save" },
			}),
		),
	]);
}

function render(state: State, ctx: GuildCtx) {
	const d = draftOf(state);
	return d ? renderDraft(d, state, ctx) : renderList(state, ctx);
}

// ---------------------------------------------------------------- forms

function namesForm(d: Draft) {
	return modal<PanelPress>({
		title: "Rank names",
		keepDraft: false,
		items: [
			labelled({
				label: "Names",
				description:
					"One per line, typed after /rank. Upper and lower case don't matter.",
				key: "names",
				input: textInput({
					style: "paragraph",
					placeholder: "sub-10\nsub 10",
					required: false,
					maxLength: 500,
					value: d.names.join("\n"),
				}),
			}),
		],
		on: { t: "names" },
	});
}

function customForm(d: Draft) {
	return modal<PanelPress>({
		title: "Time",
		keepDraft: false,
		items: [
			labelled({
				label: "Under",
				description: "Like 7m 30s or 1h.",
				key: "time",
				input: textInput({
					maxLength: 50,
					...(d.time === undefined
						? {}
						: { value: durationFormat(d.time) }),
				}),
			}),
		],
		on: { t: "custom" },
	});
}

// ---------------------------------------------------------------- answering

/** The server's custom emojis, as many as the emoji menu lists. */
async function loadServerEmojis(ctx: GuildCtx): Promise<Emoji[]> {
	const guildId = ctx.guild.id;
	const ids = ctx.guilds.emojiIds(guildId).slice(0, MAX_EMOJIS);
	const found = await Promise.all(
		ids.map(async (id) => {
			const e = await loadEmoji(ctx, guildId, id);
			return e
				? {
						id: e.id,
						name: e.name,
						...(e.animated ? { animated: true } : {}),
					}
				: undefined;
		}),
	);
	return found.flatMap((e) => (e ? [e] : []));
}

async function loadPanelState(
	ctx: GuildCtx,
	more: { draft?: Draft } = {},
): Promise<State> {
	const guildId = ctx.guild.id;
	const config = await loadQuickrankConfig(guildId);
	return {
		ranks: ranksOf(ctx.guilds, guildId, config),
		...(config.managerRole ? { managerRole: config.managerRole } : {}),
		emojis: await loadServerEmojis(ctx),
		...more,
	};
}

/** Why the presser can't make `id` a rank, or a role a rank gives; undefined if they can. */
function whyNotRankable(ctx: GuildCtx, id: RoleId): string | undefined {
	const guildId = ctx.guild.id;
	const role = ctx.guilds.role(guildId, id);
	if (id === everyoneRole(guildId)) return "@everyone can't be a rank.";
	if (role?.managed)
		return `<@&${id}> belongs to an integration (like a bot's own role or the Server Booster role), so nobody can give it.`;
	const can = canManageRole(ctx, id, "runner");
	if (can === "permission")
		return "You need the **Manage Roles** permission to set up ranks.";
	if (can === "position")
		return `You can't give <@&${id}>: it isn't below your highest role.`;
	return undefined;
}

/** "SUB-10" and "sub10" match: lower case, letters and digits only. */
const bare = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Makes each role a rank named after it (lower case), with the server emoji of the same
 * name when it's free. Roles that are ranks already are left as they are.
 */
async function addMany(ctx: GuildCtx, state: State, ids: RoleId[]) {
	const guildId = ctx.guild.id;
	for (const id of ids) {
		const no = whyNotRankable(ctx, id);
		if (no) return { response: warning(no) };
	}
	const emojis = state.emojis ?? [];
	const skipped: string[] = [];
	const unnamed: string[] = [];
	await updateQuickrankConfig(guildId, (config) => {
		const ranked = rankRoleIds(config);
		for (const id of ids) {
			if (ranked.has(id)) {
				skipped.push(id);
				continue;
			}
			const name = (ctx.guilds.role(guildId, id)?.name ?? "")
				.replaceAll(",", "")
				.trim();
			const key = name.toLowerCase();
			const named =
				!!key &&
				!isPrototypeKey(key) &&
				!Object.hasOwn(config.byName, key);
			if (named) config.byName[key] = { name, role: id };
			// a name with no letters or digits matches no emoji
			const emoji = bare(name)
				? emojis.find(
						(e) =>
							bare(e.name) === bare(name) &&
							!Object.hasOwn(config.byEmoji, e.id),
					)
				: undefined;
			if (emoji) config.byEmoji[emoji.id] = id;
			if (!named && !emoji) unnamed.push(id);
		}
	});
	const notes = [
		...(skipped.length
			? [
					`${humanList(roleMentions(skipped), "and")} ${skipped.length === 1 ? "is a rank" : "are ranks"} already.`,
				]
			: []),
		...(unnamed.length
			? [
					`${humanList(roleMentions(unnamed), "and")}: another rank has that name, so add ${unnamed.length === 1 ? "it" : "them"} with **Add a rank**.`,
				]
			: []),
	];
	return {
		state: await loadPanelState(ctx),
		...(notes.length
			? {
					response: reply(raw(notes.join("\n")), {
						visibility: "private",
					}),
				}
			: {}),
	};
}

const TAG = {
	settings: "a",
	new: "n",
	edit: "e",
	cancel: "c",
	save: "s",
	delete: "d",
	manager: "m",
	set: "v",
	names: "x",
	custom: "t",
	many: "y",
} as const;
const PARTS: Part[] = ["role", "emoji", "time", "gives"];
const PLAIN = ["settings", "new", "cancel", "save", "names", "custom"] as const;

/** The panel with the draft changed. */
const withDraft = (state: State, d: Draft, next: Partial<Draft>) => ({
	state: { ...state, draft: { ...d, ...next } },
});

/** One of the draft's menus: its role, the roles it also gives, its emoji or its time. */
function setPart(
	ctx: GuildCtx,
	state: State,
	d: Draft,
	part: Part,
	v: string[],
): Update<State, PanelPress> {
	switch (part) {
		case "role": {
			const role = ctx.input?.roles()[0];
			if (!role) return {};
			const no = whyNotRankable(ctx, role);
			if (no) return { response: warning(no) };
			if (role !== editing(d) && state.ranks.some((r) => r.role === role))
				return {
					response: warning(
						`<@&${role}> is a rank already: Cancel, then Edit it.`,
					),
				};
			return withDraft(state, d, {
				role,
				gives: d.gives.filter((g) => g !== role),
			});
		}
		case "gives": {
			const gives = ctx.input?.roles() ?? [];
			for (const id of gives) {
				const no = whyNotRankable(ctx, id);
				if (no) return { response: warning(no) };
			}
			return withDraft(state, d, {
				gives: gives.filter((g) => g !== d.role),
			});
		}
		case "emoji": {
			const id = v[0];
			if (!id || id === NONE)
				return withDraft(state, d, { emoji: undefined });
			const taken = state.ranks.find(
				(r) => r.emoji === id && r.role !== editing(d),
			);
			if (taken)
				return {
					response: warning(
						`${emojiText(id, state.emojis)} gives <@&${taken.role}> already: choose another emoji.`,
					),
				};
			return withDraft(state, d, { emoji: id });
		}
		case "time": {
			if (v[0] === CUSTOM) return { modal: customForm(d) };
			if (!v[0] || v[0] === NONE)
				return withDraft(state, d, { time: undefined });
			const ms = Number(v[0]);
			return Number.isFinite(ms) && ms > 0
				? withDraft(state, d, { time: ms })
				: {};
		}
	}
}

/** The names form: opens it, then checks and sets the names typed. */
function setNames(
	ctx: GuildCtx,
	state: State,
	d: Draft,
): Update<State, PanelPress> {
	// the Change button opens the form; the form's answer comes back here
	if (!ctx.input?.fields.has("names")) return { modal: namesForm(d) };
	const names = [
		...new Set(
			ctx.input
				.text("names")
				.split("\n")
				.map((n) => n.trim())
				.filter((n) => n),
		),
	];
	const bad = names.find((n) => n.includes(","));
	if (bad)
		return {
			response: warning(
				`${inline(bad)} can't be a name: names can't have commas.`,
			),
		};
	// names are stored as object keys (QuickrankConfig.byName)
	const reserved = names.find((n) => isPrototypeKey(n.toLowerCase()));
	if (reserved)
		return {
			response: warning(
				`${inline(reserved)} can't be a name. Choose another.`,
			),
		};
	const taken = names.find((n) =>
		state.ranks.some(
			(r) =>
				r.role !== editing(d) &&
				r.names.some((x) => x.toLowerCase() === n.toLowerCase()),
		),
	);
	if (taken)
		return {
			response: warning(
				`${inline(taken)} is another rank's name already: choose another.`,
			),
		};
	return withDraft(state, d, { names });
}

/** The Custom… form's answer: a time of at least a second. */
function setCustomTime(
	ctx: GuildCtx,
	state: State,
	d: Draft,
): Update<State, PanelPress> {
	const text = ctx.input?.text("time") ?? "";
	const r = durationFromText(text);
	if ("error" in r || r.rest || r.ms < 1000)
		return {
			response: warning(
				`I can't read ${inline(text)} as a time: try something like \`7m 30s\` or \`1h\`.`,
			),
		};
	return withDraft(state, d, { time: r.ms });
}

/** Edit: the rank page for a rank, read again (it may be gone). */
async function editRank(
	ctx: GuildCtx,
	role: RoleId,
): Promise<Update<State, PanelPress>> {
	const fresh = await loadPanelState(ctx);
	const r = fresh.ranks.find((x) => x.role === role);
	if (!r)
		return {
			state: fresh,
			response: warning("That rank was deleted already."),
		};
	const page = { ...fresh, draft: { ...r, editing: r.role } };
	return { state: page };
}

/** Who can give ranks: sets or clears the quickrank role. */
async function setManagerRole(
	ctx: GuildCtx,
	role: RoleId | undefined,
): Promise<Update<State, PanelPress>> {
	if (role) {
		// whoever sets it must be able to give every rank it lets others give, and what
		// they also give: the stored ranks (another panel may have added one since this one
		// was drawn)
		const config = await loadQuickrankConfig(ctx.guild.id);
		for (const id of withAlsoGiven([...rankRoleIds(config)], config)) {
			const no = whyNotRankable(ctx, id);
			if (no) return { response: warning(no) };
		}
	}
	await updateQuickrankConfig(ctx.guild.id, (config) => {
		if (role) config.managerRole = role;
		else delete config.managerRole;
	});
	return { state: await loadPanelState(ctx) };
}

/** Saves the draft as a rank (replacing the one it edits). */
async function saveDraft(
	ctx: GuildCtx,
	d: Draft,
): Promise<Update<State, PanelPress>> {
	for (const id of [d.role, ...d.gives]) {
		const no = whyNotRankable(ctx, id);
		if (no) return { response: warning(no) };
	}
	await updateQuickrankConfig(ctx.guild.id, (config) =>
		saveRank(config, d, editing(d)),
	);
	return { state: await loadPanelState(ctx) };
}

export const quickrankPanel = element<State, PanelPress, InServer>({
	kind: "QUICKRANK",
	state: STATE,
	home: (ctx) => loadPanelState(ctx),
	openedBy: { slash: "quickrank" },
	requires: manageServer,
	encode(msg) {
		switch (msg.t) {
			case "edit":
			case "delete":
				return [TAG[msg.t], msg.role];
			case "set":
				return [TAG.set, msg.part];
			default:
				// a select's choices (manager, many) come after its parts
				return [TAG[msg.t]];
		}
	},
	decode([tag, a, ...rest]) {
		switch (tag) {
			// the role menus' values are read from ctx.input
			case TAG.manager:
				return { t: "manager" };
			case TAG.many:
				return { t: "many" };
			// a select's choices come after its parts
			case TAG.set: {
				const p = PARTS.find((x) => x === a);
				return p ? { t: "set", part: p, values: rest } : undefined;
			}
			// the ids the bot put in its own custom_id
			case TAG.edit:
			case TAG.delete:
				return a && /^\d+$/.test(a)
					? {
							t: tag === TAG.edit ? "edit" : "delete",
							role: a as RoleId,
						}
					: undefined;
			default: {
				const t = PLAIN.find((k) => TAG[k] === tag);
				return t ? { t } : undefined;
			}
		}
	},
	render,
	async update(state, msg, ctx) {
		const guildId = ctx.guild.id;
		const d = draftOf(state);
		switch (msg.t) {
			case "settings":
				return { response: await backToSettings(ctx) };
			case "many":
				return await addMany(ctx, state, ctx.input?.roles() ?? []);
			case "new":
				return {
					state: await loadPanelState(ctx, {
						draft: { role: NO_ROLE, names: [], gives: [] },
					}),
				};
			case "edit":
				return await editRank(ctx, msg.role);
			case "cancel":
				return { state: await loadPanelState(ctx) };
			case "delete":
				await updateQuickrankConfig(guildId, (config) =>
					removeRank(config, msg.role),
				);
				return { state: await loadPanelState(ctx) };
			case "manager":
				return await setManagerRole(ctx, ctx.input?.roles()[0]);
			case "set":
				return d ? setPart(ctx, state, d, msg.part, msg.values) : {};
			case "names":
				return d ? setNames(ctx, state, d) : {};
			case "custom":
				return d ? setCustomTime(ctx, state, d) : {};
			case "save":
				return d?.role ? await saveDraft(ctx, d) : {};
		}
	},
});

export const quickrankCommand: Command = command({
	name: "quickrank",
	docs: {
		// the guide is /help/quickrank
		path: "/help/quickrank/panel",
		description:
			"Set up ranks: a panel of the roles your moderators can give quickly, their names, emojis and times, and who can give them.",
		slashDescription:
			"Set up ranks: roles your moderators can give quickly, and who can give them.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
	},
	args: {},
	requires: manageServer,
	async run(ctx) {
		return quickrankPanel.create(ctx, await loadPanelState(ctx), {
			visibility: "private",
		});
	},
});

/** /settings: the ranks page, in place of the pressed message. */
export async function quickrankPage(ctx: GuildCtx): Promise<Response> {
	return quickrankPanel.swapIn(ctx, await loadPanelState(ctx));
}

export async function quickrankSummary(ctx: GuildCtx): Promise<string> {
	const guildId = ctx.guild.id;
	const count = ranksOf(
		ctx.guilds,
		guildId,
		await loadQuickrankConfig(guildId),
	).length;
	return count ? `${count} ${plural(count, "rank")}` : "No ranks yet.";
}
