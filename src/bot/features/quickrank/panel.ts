// `/quickrank` opens a
// private panel of the server's ranks, instead of seven setup commands (a name, an emoji, a
// time and a "provides" per command, `list`, `remove role`, `set role`).
//
// Each rank is a card: its role, the names typed after /rank, its emoji, its time and the
// ranks it also gives, with an Edit button; a line under it says when inter·punct can't
// give the role. "Add a rank" and Edit open the same page: the role, a menu of the
// server's own emojis, a time menu (or Custom… to type one), an "also gives" role menu and
// a form for the names. Under them the rank reads as a sentence. Who may give ranks is a
// role menu on the panel itself.
//
// Giving a rank is in give.ts (Apps → interpunct on the member's message) and reactions.ts.

import { backToSettings } from "../settings/back";
import { durationFormat } from "../../../lib/duration-format";
import { isPrototypeKey } from "../../../lib/safekeys";
import { durationFromText } from "../../framework/duration";
import {
	button,
	canManageRole,
	command,
	container,
	element,
	labelled,
	layout,
	modal,
	raw,
	reply,
	roleSelect,
	row,
	section,
	select,
	separator,
	textBlock,
	textInput,
	type Command,
	type Ctx,
	type GuildCtx,
	type Response,
	type InServer,
	type Update,
} from "../../framework";
import {
	loadQuickrankConfig,
	quickrankRoles,
	updateQuickrankConfig,
	type QuickrankConfig,
} from "./storage";

/** A rank as the panel shows it: a role and the ways to give it. */
export type Rank = {
	role: string;
	/** typed after /rank; as they were set (the lookup is lower case) */
	names: string[];
	/** a custom emoji's id */
	emoji?: string;
	/** "under this long": /rank sub-N and Give a rank's time give it */
	time?: number;
	/** the roles it also gives */
	gives: string[];
};

type Draft = Rank & {
	/** the rank it changes; none: a new rank (its role is still to pick) */
	editing?: string;
};

type Emoji = { id: string; name: string };

type State = {
	ranks: Rank[];
	managerRole?: string;
	draft?: Draft;
	/** the server's custom emojis (their names, and the rank page's emoji menu) */
	emojis?: Emoji[];
};

type Part = "role" | "emoji" | "time" | "gives";

type Msg =
	| { t: "settings" }
	| { t: "new" }
	| { t: "edit"; role: string }
	| { t: "cancel" }
	| { t: "save" }
	| { t: "delete"; role: string }
	| { t: "manager"; values: string[] }
	| { t: "set"; part: Part; values: string[] }
	| { t: "names" }
	| { t: "custom" }
	| { t: "many"; values: string[] };

const WARNING = 0xc46800;
const ON = 0x23a55a;
const M = 60_000;
const TIMES = [5, 10, 15, 20, 30, 60].map((m) => m * M);
const NONE = "none";
const CUSTOM = "custom";
/** the emoji menu: 24 emojis and "No emoji" (Discord's limit is 25 options) */
const MAX_EMOJIS = 24;

// ---------------------------------------------------------------- ranks

/** The ranks in the settings, highest role first. */
export function ranksOf(
	ctx: Pick<Ctx, "guilds">,
	guildId: string,
	config: QuickrankConfig,
): Rank[] {
	const position = (id: string) =>
		ctx.guilds.role(guildId, id)?.position ?? -1;
	return [...quickrankRoles(config)]
		.map((role) => {
			const time = config.timeAlias.find(
				(t) => t.role === role && t.ltgt === "<",
			)?.ms;
			const emoji = Object.entries(config.emojiAlias).find(
				([, r]) => r.role === role,
			)?.[0];
			return {
				role,
				names: Object.values(config.nameAlias)
					.filter((n) => n.role === role)
					.map((n) => n.name),
				...(emoji === undefined ? {} : { emoji }),
				...(time === undefined ? {} : { time }),
				// eslint-disable-next-line local/no-proto-key-lookup -- providesAlias is null-prototype (quickrank storage)
				gives: (config.providesAlias[role] ?? []).map((p) => p.role),
			};
		})
		.sort((a, b) => position(b.role) - position(a.role));
}

/** Takes a role's names, emoji, "under" time and provides out of the settings. */
function clearRank(config: QuickrankConfig, role: string) {
	for (const [key, r] of Object.entries(config.nameAlias))
		if (r.role === role) delete config.nameAlias[key];
	for (const [key, r] of Object.entries(config.emojiAlias))
		if (r.role === role) delete config.emojiAlias[key];
	config.timeAlias = config.timeAlias.filter(
		(t) => !(t.role === role && t.ltgt === "<"),
	);
	delete config.providesAlias[role];
}

const roles = (ids: readonly string[]) => ids.map((id) => `<@&${id}>`);
const code = (s: string) => "`" + s.replaceAll("`", "ˋ") + "`";

/** "a, b and c" */
function and(items: readonly string[]): string {
	if (items.length < 2) return items.join("");
	return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** A custom emoji by its id, with its name where the panel has it. */
const emojiText = (id: string, emojis: readonly Emoji[] = []) =>
	`<:${emojis.find((e) => e.id === id)?.name ?? "emoji"}:${id}>`;
const under = (ms: number) => `under ${durationFormat(ms)}`;

/** What can't work about a rank: inter·punct can't give its role, or a role it gives. */
function problem(ctx: GuildCtx, r: Rank): string | undefined {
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
		...r.names.map(code),
		...(r.time !== undefined ? [under(r.time)] : []),
	];
	const lines = [
		`<@&${r.role}>${ways.length ? " · " + ways.join(" · ") : ""}`,
		...(r.gives.length ? [`-# Also gives ${and(roles(r.gives))}`] : []),
	];
	const trouble = problem(ctx, r);
	return [
		section<Msg>(
			[raw(lines.join("\n"))],
			button({ label: "Edit", on: { t: "edit", role: r.role } }),
		),
		...(trouble ? [textBlock(raw(trouble))] : []),
	];
}

function renderList(state: State, ctx: GuildCtx) {
	const n = state.ranks.length;
	const broken = state.ranks.some((r) => problem(ctx, r));
	return layout<Msg>([
		row<Msg>(button({ label: "‹ All settings", on: { t: "settings" } })),
		container<Msg>({ accent: broken ? WARNING : n ? ON : undefined }, [
			textBlock(
				raw(
					`## 🏅 Quickrank\n-# ${n ? `${n} rank${n === 1 ? "" : "s"}` : "No ranks yet"}`,
				),
			),
			...(n
				? state.ranks.flatMap((r) => card(ctx, r, state.emojis ?? []))
				: [
						textBlock(
							raw(
								"A rank is a role your moderators give in two clicks, like a speedrun time or a verified tag. It can give other roles with it.",
							),
						),
					]),
		]),
		container<Msg>({}, [
			textBlock(
				raw(
					"**Who can give ranks**\n-# Members with Manage Roles, the ranks below their highest role. Members with this role, every rank:",
				),
			),
			row<Msg>(
				roleSelect<Msg>({
					placeholder: "Only members with Manage Roles",
					min: 0,
					max: 1,
					defaults: state.managerRole ? [state.managerRole] : [],
					on: { t: "manager", values: [] },
				}),
			),
			separator(),
			textBlock(
				raw(
					"-# To give a rank: react to the member's message with its emoji, then ✅. Or right-click (or long-press) the message → **Apps** → **interpunct** → the rank. Or `/rank`.",
				),
			),
		]),
		row<Msg>(
			button({
				label: "Add a rank",
				emoji: "➕",
				style: "primary",
				on: { t: "new" },
			}),
		),
		container<Msg>({}, [
			textBlock(
				raw(
					"**Add many ranks at once**\n-# Each role becomes a rank named after it, with the server emoji of the same name if there is one. Edit them after for a time or what they also give.",
				),
			),
			row<Msg>(
				roleSelect<Msg>({
					placeholder: "Choose roles",
					min: 1,
					max: 25,
					on: { t: "many", values: [] },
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
		? `<@&${d.role}>, and with it ${and(roles(d.gives))}`
		: `<@&${d.role}>`;
	const ways = [
		"from the member's message (**Apps** → **interpunct**)",
		...(d.emoji ? [`by reacting with ${emojiText(d.emoji, emojis)}`] : []),
		...(d.names.length
			? [`with \`/rank\` and ${and(d.names.map(code))}`]
			: []),
		...(d.time !== undefined ? [`for a time ${under(d.time)}`] : []),
	];
	return `This rank gives ${gives}.\nModerators give it ${and(ways)}.`;
}

function renderDraft(d: Draft, state: State, ctx: GuildCtx) {
	const emojis = state.emojis ?? [];
	const times =
		d.time === undefined || TIMES.includes(d.time)
			? TIMES
			: [...TIMES, d.time].sort((a, b) => a - b);
	const trouble = d.role ? problem(ctx, d) : undefined;
	return layout<Msg>([
		row<Msg>(
			button({ label: "‹ Cancel", on: { t: "cancel" } }),
			...(d.editing === undefined
				? []
				: [
						button<Msg>({
							label: "Delete this rank",
							style: "danger",
							on: { t: "delete", role: d.editing },
						}),
					]),
		),
		textBlock(
			raw(
				d.editing === undefined
					? "## New rank"
					: `## Change <@&${d.editing}>`,
			),
		),
		container<Msg>({}, [
			textBlock(raw("**Role**\n-# The role this rank gives.")),
			row<Msg>(
				roleSelect<Msg>({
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
			row<Msg>(
				roleSelect<Msg>({
					placeholder: "Nothing else",
					min: 0,
					max: 10,
					defaults: d.gives,
					on: { t: "set", part: "gives", values: [] },
				}),
			),
			textBlock(
				raw(
					"**Emoji**\n-# React with it on a member's message, then click ✅.",
				),
			),
			row<Msg>(
				select<Msg>({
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
			textBlock(
				raw(
					"**Time**\n-# For timed ranks: a time under this gives the rank.",
				),
			),
			row<Msg>(
				select<Msg>({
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
			section<Msg>(
				[
					raw(
						`**Names** · ${d.names.length ? d.names.map(code).join(", ") : "none"}\n-# Typed after \`/rank\`, like \`/rank @member sub-10\`.`,
					),
				],
				button({ label: "Change", on: { t: "names" } }),
			),
		]),
		container<Msg>(
			{ accent: trouble ? WARNING : d.role ? ON : undefined },
			[
				textBlock(raw(sentence(d, emojis))),
				...(trouble ? [textBlock(raw(trouble))] : []),
			],
		),
		row<Msg>(
			button({
				label:
					d.editing === undefined ? "Add the rank" : "Save changes",
				style: "success",
				disabled: !d.role,
				on: { t: "save" },
			}),
		),
	]);
}

function render(state: State, ctx: GuildCtx) {
	return state.draft
		? renderDraft(state.draft, state, ctx)
		: renderList(state, ctx);
}

// ---------------------------------------------------------------- forms

function namesForm(d: Draft) {
	return modal<Msg>({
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
	return modal<Msg>({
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

const warn = (text: string) =>
	reply(raw(text), { visibility: "private", tone: "warning" });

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
	const config = await loadQuickrankConfig(guildId);
	return {
		ranks: ranksOf(ctx, guildId, config),
		...(config.managerRole ? { managerRole: config.managerRole } : {}),
		emojis: await emojisOf(ctx, guildId),
		...more,
	};
}

/** Why the presser can't make `id` a rank, or one a rank gives. */
function cantUse(ctx: GuildCtx, id: string): string | undefined {
	const guildId = ctx.guild.id;
	const role = ctx.guilds.role(guildId, id);
	if (id === guildId) return "@everyone can't be a rank.";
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
async function addMany(ctx: GuildCtx, state: State, ids: string[]) {
	const guildId = ctx.guild.id;
	for (const id of ids) {
		const no = cantUse(ctx, id);
		if (no) return { response: warn(no) };
	}
	const emojis = state.emojis ?? [];
	const skipped: string[] = [];
	const unnamed: string[] = [];
	await updateQuickrankConfig(guildId, (config) => {
		const ranked = new Set(quickrankRoles(config));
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
				!Object.hasOwn(config.nameAlias, key);
			if (named) config.nameAlias[key] = { name, role: id };
			const emoji = emojis.find(
				(e) =>
					bare(e.name) === bare(name) &&
					!Object.hasOwn(config.emojiAlias, e.id),
			);
			if (emoji) config.emojiAlias[emoji.id] = { role: id };
			if (!named && !emoji) unnamed.push(id);
		}
	});
	const notes = [
		...(skipped.length
			? [
					`${and(roles(skipped))} ${skipped.length === 1 ? "is a rank" : "are ranks"} already.`,
				]
			: []),
		...(unnamed.length
			? [
					`${and(roles(unnamed))}: another rank has that name, so add ${unnamed.length === 1 ? "it" : "them"} with **Add a rank**.`,
				]
			: []),
	];
	return {
		state: await stateOf(ctx),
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
): Update<State, Msg> {
	switch (part) {
		case "role": {
			const role = v[0];
			if (!role) return {};
			const no = cantUse(ctx, role);
			if (no) return { response: warn(no) };
			if (role !== d.editing && state.ranks.some((r) => r.role === role))
				return {
					response: warn(
						`<@&${role}> is a rank already: Cancel, then Edit it.`,
					),
				};
			return withDraft(state, d, {
				role,
				gives: d.gives.filter((g) => g !== role),
			});
		}
		case "gives": {
			for (const id of v) {
				const no = cantUse(ctx, id);
				if (no) return { response: warn(no) };
			}
			return withDraft(state, d, {
				gives: v.filter((g) => g !== d.role),
			});
		}
		case "emoji": {
			const id = v[0];
			if (!id || id === NONE)
				return withDraft(state, d, { emoji: undefined });
			const taken = state.ranks.find(
				(r) => r.emoji === id && r.role !== d.editing,
			);
			if (taken)
				return {
					response: warn(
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
	return {};
}

/** The names form: opens it, then checks and sets the names typed. */
function setNames(ctx: GuildCtx, state: State, d: Draft): Update<State, Msg> {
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
			response: warn(
				`${code(bad)} can't be a name: names can't have commas.`,
			),
		};
	// names are stored as object keys (QuickrankConfig.nameAlias)
	const reserved = names.find((n) => isPrototypeKey(n.toLowerCase()));
	if (reserved)
		return {
			response: warn(
				`${code(reserved)} can't be a name. Choose another.`,
			),
		};
	const taken = names.find((n) =>
		state.ranks.some(
			(r) =>
				r.role !== d.editing &&
				r.names.some((x) => x.toLowerCase() === n.toLowerCase()),
		),
	);
	if (taken)
		return {
			response: warn(
				`${code(taken)} is another rank's name already: choose another.`,
			),
		};
	return withDraft(state, d, { names });
}

/** Saves the draft as a rank (replacing the one it edits). */
async function saveDraft(ctx: GuildCtx, d: Draft): Promise<Update<State, Msg>> {
	for (const id of [d.role, ...d.gives]) {
		const no = cantUse(ctx, id);
		if (no) return { response: warn(no) };
	}
	await updateQuickrankConfig(ctx.guild.id, (config) => {
		if (d.editing) clearRank(config, d.editing);
		clearRank(config, d.role);
		for (const name of d.names)
			config.nameAlias[name.toLowerCase()] = {
				name,
				role: d.role,
			};
		if (d.emoji) config.emojiAlias[d.emoji] = { role: d.role };
		if (d.time !== undefined)
			config.timeAlias.push({
				ms: d.time,
				ltgt: "<",
				role: d.role,
			});
		if (d.gives.length)
			config.providesAlias[d.role] = d.gives.map((role) => ({
				role,
			}));
	});
	return { state: await stateOf(ctx) };
}

export const quickrankPanel = element<State, Msg, InServer>({
	kind: "QUICKRANK",
	openedBy: { slash: "quickrank" },
	requires: { guild: true, runner: ["manage_server"] },
	encode(msg) {
		switch (msg.t) {
			case "edit":
			case "delete":
				return [TAG[msg.t], msg.role];
			case "manager":
			case "many":
				return [TAG[msg.t]];
			case "set":
				return [TAG.set, msg.part];
			default:
				return [TAG[msg.t]];
		}
	},
	decode([tag, a, ...rest]) {
		switch (tag) {
			// a select's choices come after its parts
			case TAG.manager:
				return { t: "manager", values: a ? [a, ...rest] : [] };
			case TAG.many:
				return { t: "many", values: a ? [a, ...rest] : [] };
			case TAG.set: {
				const p = PARTS.find((x) => x === a);
				return p ? { t: "set", part: p, values: rest } : undefined;
			}
			case TAG.edit:
			case TAG.delete:
				return a && /^\d+$/.test(a)
					? { t: tag === TAG.edit ? "edit" : "delete", role: a }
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
		const d = state.draft;
		switch (msg.t) {
			case "settings":
				return { response: await backToSettings(ctx) };
			case "many":
				return await addMany(ctx, state, msg.values);
			case "new":
				return {
					state: await stateOf(ctx, {
						draft: { role: "", names: [], gives: [] },
					}),
				};
			case "edit": {
				const fresh = await stateOf(ctx);
				const r = fresh.ranks.find((x) => x.role === msg.role);
				if (!r)
					return {
						state: fresh,
						response: warn("That rank was deleted already."),
					};
				return {
					state: { ...fresh, draft: { ...r, editing: r.role } },
				};
			}
			case "cancel":
				return { state: await stateOf(ctx) };
			case "delete":
				await updateQuickrankConfig(guildId, (config) =>
					clearRank(config, msg.role),
				);
				return { state: await stateOf(ctx) };
			case "manager": {
				const role = msg.values[0];
				if (role) {
					// whoever sets it must be able to give every rank it lets others give
					for (const r of state.ranks) {
						const no = cantUse(ctx, r.role);
						if (no) return { response: warn(no) };
					}
				}
				await updateQuickrankConfig(guildId, (config) => {
					if (role) config.managerRole = role;
					else delete config.managerRole;
				});
				return { state: await stateOf(ctx) };
			}
			case "set":
				return d ? setPart(ctx, state, d, msg.part, msg.values) : {};
			case "names":
				return d ? setNames(ctx, state, d) : {};
			case "custom": {
				if (!d) return {};
				const text = ctx.input?.text("time") ?? "";
				const r = durationFromText(text);
				if ("error" in r || r.rest || r.ms < 1000)
					return {
						response: warn(
							`I can't read ${code(text)} as a time: try something like \`7m 30s\` or \`1h\`.`,
						),
					};
				return withDraft(state, d, { time: r.ms });
			}
			case "save":
				return d?.role ? await saveDraft(ctx, d) : {};
		}
	},
});

export const panelCommand: Command = command({
	name: "quickrank",
	docs: {
		// the guide is /help/quickrank
		path: "/help/quickrank/panel",
		usage: "quickrank",
		description:
			"Set up ranks: a panel of the roles your moderators can give quickly, their names, emojis and times, and who can give them.",
		slashDescription:
			"Set up ranks: roles your moderators can give quickly, and who can give them.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
	},
	args: {},
	requires: { guild: true, runner: ["manage_server"] },
	async run(ctx) {
		return quickrankPanel.create(ctx, await stateOf(ctx), {
			visibility: "private",
		});
	},
});

/** /settings: the ranks page, in place of the pressed message. */
export async function quickrankPage(ctx: GuildCtx): Promise<Response> {
	return quickrankPanel.swapIn(ctx, await stateOf(ctx));
}

export async function quickrankSummary(ctx: GuildCtx): Promise<string> {
	const guildId = ctx.guild.id;
	const count = ranksOf(
		ctx,
		guildId,
		await loadQuickrankConfig(guildId),
	).length;
	return count ? `${count} rank${count === 1 ? "" : "s"}` : "No ranks yet.";
}
