// `/quickrank` opens a private panel of the server's ranks.
//
// Each rank is a card (the framework's card list, 5 to a page, with a menu that jumps to a
// rank past one page): its role, the names typed after /rank, its emoji, its time and the
// ranks it also gives, with an Edit button; the card turns orange and says so when
// inter·punct can't give the role. "Add a rank" and Edit open the same page: the role, an
// emoji menu (the server's own emojis, or "Type an emoji…" for any), a time menu (or
// Custom… to type one), an "also gives" role menu and a form for the names. Under them the
// rank reads as a sentence. Choosing a role that is a rank already in Add opens that rank's
// page. "Add many ranks at once" is on the empty panel beside Add a rank, and on the new
// rank's page. Delete this rank deletes it at once, and the list then offers Undo. Who may
// give ranks is a role menu on the panel itself.
//
// Giving a rank is in give.ts (Apps → Give rank on the member's message or the member) and
// reactions.ts.

import { openSettings } from "../settings";
import { isPrototypeKey } from "../../../lib/safekeys";
import {
	userMarkdown,
	code,
	joinText,
	Text,
	userPlain,
	type Catalog,
	type Plain,
	bareName,
	NONE,
	serverEmojis,
	unlistedEmojis,
	emojiForm,
	EMOJI_FIELD,
	storedEmojiMarkup,
	TYPE_EMOJI,
	typedEmoji,
	typeEmojiOption,
	MAX_MENU_EMOJIS,
	areaHeading,
	type SettingsArea,
	ACCENT,
	button,
	canManageRole,
	cardList,
	jumpPage,
	type ItemCard,
	slashMention,
	command,
	type Command,
	container,
	element,
	type GuildCtx,
	type InServer,
	labelled,
	layout,
	manageServer,
	modal,
	reply,
	type Response,
	roleSelect,
	row,
	section,
	select,
	textBlock,
	textInput,
	type Update,
	warning,
	CUSTOM_TIME,
	customTime,
	customTimeOption,
	deletedAlready,
	pickedTime,
	timesWith,
	withDraft,
} from "../../framework";
import {
	rankRoleIds,
	ranksOf,
	removeRank,
	roleList,
	roleMention,
	saveRank,
	textList,
	withAlsoGiven,
	type Rank,
} from "./ranks";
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
import { MINUTE } from "../../../lib/time-units";
import { plainOf } from "../../framework";

// The panel's stored state (its elements row), read through STATE: the list of ranks, or
// a rank's page, whose draft is a new rank or a change to one (`editing`, the rank it
// changes). Rows stored before have the same form.
const RANK_FIELDS = {
	role: snowflake.role,
	names: arrayOf(string),
	gives: arrayOf(snowflake.role),
};
const RANK_OPTIONAL = { emoji: string, time: number };
const DRAFT_OPTIONAL = {
	...RANK_OPTIONAL,
	/** a time typed in the Custom… form that isn't one, kept until it's fixed */
	timeTyped: string,
};
const CHANGED_RANK = object(
	{ ...RANK_FIELDS, editing: snowflake.role },
	DRAFT_OPTIONAL,
);
/** a new rank: its role is still to pick */
const NEW_RANK = object(RANK_FIELDS, DRAFT_OPTIONAL);
const DRAFT = oneOf(CHANGED_RANK, NEW_RANK);
type Draft = Infer<typeof DRAFT>;
const isChange = (d: Draft): d is Infer<typeof CHANGED_RANK> => "editing" in d;
/** The role of a new rank's draft before one is chosen: no role, a sentinel. */
const NO_ROLE = "" as RoleId;

/** The rank a draft changes; undefined for a new rank. */
const editing = (d: Draft): RoleId | undefined =>
	isChange(d) ? d.editing : undefined;

const EMOJI = object({ id: string, name: string }, { animated: boolean });

const RANK = object(RANK_FIELDS, RANK_OPTIONAL);
const LIST_FIELDS = { ranks: arrayOf(RANK) };
const LIST_OPTIONAL = {
	managerRoles: arrayOf(snowflake.role),
	/** the one quickrank role of panels drawn before there could be several */
	managerRole: snowflake.role,
	/** the server's custom emojis the rank page's emoji menu lists */
	emojis: arrayOf(EMOJI),
	/** how many more the server has than the menu lists */
	unlisted: number,
	/** the rank Delete this rank just deleted: the list offers Undo */
	deleted: RANK,
	/** the list's page, counting from 1 (kept while a rank's page is open) */
	page: number,
};
/** a rank's page */
const RANK_PAGE = object({ ...LIST_FIELDS, draft: DRAFT }, LIST_OPTIONAL);
/** the list: a draft that doesn't fit isn't read as the list */
const LIST = object(LIST_FIELDS, { ...LIST_OPTIONAL, draft: absent });
const STATE = oneOf(RANK_PAGE, LIST);
type State = Infer<typeof STATE>;
/** How many quickrank roles there can be. */
const MAX_MANAGER_ROLES = 10;

/** The quickrank roles the panel shows (a panel drawn before there could be several has one). */
const managerRolesOf = (s: State): RoleId[] =>
	s.managerRoles ?? (s.managerRole ? [s.managerRole] : []);

const isRankPage = (s: State): s is Infer<typeof RANK_PAGE> => "draft" in s;
/** The draft of a rank's page; undefined on the list. */
const draftOf = (state: State): Draft | undefined =>
	isRankPage(state) ? state.draft : undefined;

type Part = "role" | "emoji" | "time" | "gives";

type Msg =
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
	| { t: "emoji" }
	| { t: "restore" }
	| { t: "many" }
	| { t: "page"; to: number }
	/** the jump menu: the chosen value is its first item's index (cardList) */
	| { t: "jump"; value?: string };

const TIMES = [5, 10, 15, 20, 30, 60].map((m) => m * MINUTE);

/** The emoji that confirms a reaction ranking (reactions.ts): it can't be a rank's. */
export const CONFIRM_EMOJI = "✅";

/**
 * A rank's emoji: a unicode one as it is, a custom one by its id, with its name where the
 * server has it (else a stand-in name, which Discord doesn't show).
 */
const emojiText = (ctx: GuildCtx, emoji: string) => {
	const e = /^\d+$/.test(emoji)
		? ctx.guilds.emoji(ctx.guild.id, emoji)
		: undefined;
	return userMarkdown(storedEmojiMarkup(emoji, e ? [e] : []));
};
const under = (t: Catalog, ms: number) =>
	t.quickrank.panel.under(t.framework.format.duration(ms));

/** What can't work about a rank: inter·punct can't give its role, or a role it gives. */
function rankProblem(ctx: GuildCtx, r: Rank): Text | undefined {
	const guildId = ctx.guild.id;
	const t = ctx.t.quickrank.panel;
	for (const id of [r.role, ...r.gives]) {
		if (!ctx.guilds.role(guildId, id)) return t.roleDeleted;
		const can = canManageRole(ctx, id, "bot");
		if (can === "permission") return t.botNeedsManageRoles;
		if (can === "position") return t.botCantGive(roleMention(id));
	}
	return undefined;
}

/**
 * What's wrong with the names typed, a line for each: a name with a comma, one the settings
 * can't store, or another rank's.
 */
function namesProblems(t: Catalog, ranks: readonly Rank[], d: Draft): Text[] {
	const said = t.quickrank.panel;
	return d.names.flatMap((n) => {
		if (n.includes(",")) return [said.comma(code(n))];
		// names are stored as object keys (QuickrankConfig.byName)
		if (isPrototypeKey(n.toLowerCase())) return [said.reserved(code(n))];
		const taken = ranks.some(
			(r) =>
				r.role !== editing(d) &&
				r.names.some((x) => x.toLowerCase() === n.toLowerCase()),
		);
		return taken ? [said.nameTakenByRank(code(n))] : [];
	});
}

/** The time typed in the Custom… form, when it isn't one. */
const timeProblem = (t: Catalog, d: Draft): Text | undefined =>
	d.timeTyped === undefined
		? undefined
		: t.quickrank.panel.cantReadTime(code(d.timeTyped));

/** What was typed on the rank page that keeps it from being saved. */
function typedProblems(t: Catalog, ranks: readonly Rank[], d: Draft): Text[] {
	const time = timeProblem(t, d);
	return [...namesProblems(t, ranks, d), ...(time ? [time] : [])];
}

/** The answer to a form whose text has problems: they're named, and it's kept on the page. */
const keptWith = (t: Catalog, problems: readonly Text[]) =>
	warning(t.quickrank.panel.kept(joinText(problems, "\n")));

// ---------------------------------------------------------------- the list

/**
 * A rank's card: its role and the ways to give it, what else it gives, and what keeps
 * inter·punct from giving it (the card is then orange), with Edit.
 */
function card(ctx: GuildCtx, r: Rank): ItemCard<Msg> {
	const t = ctx.t.quickrank.panel;
	const ways = [
		...(r.emoji ? [emojiText(ctx, r.emoji)] : []),
		...r.names.map((n) => code(n)),
		...(r.time !== undefined ? [under(ctx.t, r.time)] : []),
	];
	const lines = [
		t.card(roleMention(r.role), ways),
		...(r.gives.length ? [t.cardGives(roleList(ctx.t, r.gives))] : []),
	];
	const trouble = rankProblem(ctx, r);
	// the problem beside Edit, in the section: a card is then 4 parts, so 5 fit a page
	return {
		text: [joinText(lines, "\n"), ...(trouble ? [trouble] : [])],
		state: trouble ? "warning" : "on",
		accessory: button({ label: t.edit, on: { t: "edit", role: r.role } }),
	};
}

/** A rank in the jump menu: its role's name. */
const rankLabel = (ctx: GuildCtx, r: Rank) =>
	userPlain(
		ctx.guilds.role(ctx.guild.id, r.role)?.name ??
			plainOf(ctx.t.quickrank.give.deletedRole),
	);

/** "Add many ranks at once": a role menu, each role chosen becomes a rank. */
function addManyPart(t: Catalog) {
	const said = t.quickrank.panel;
	return [
		textBlock(said.addMany),
		row<Msg>(
			roleSelect<Msg>({
				placeholder: said.chooseRoles,
				min: 1,
				max: 25,
				on: { t: "many" },
			}),
		),
	];
}

/** Who can give ranks: a role menu, and how ranks are given. */
function whoPart(state: State, t: Catalog) {
	const said = t.quickrank.panel;
	return container<Msg>({}, [
		textBlock(said.whoCanRank),
		row<Msg>(
			roleSelect<Msg>({
				placeholder: said.onlyManageRoles,
				min: 0,
				max: MAX_MANAGER_ROLES,
				defaults: managerRolesOf(state),
				on: { t: "manager" },
			}),
		),
		textBlock(said.howToGive(slashMention("rank"))),
	]);
}

function renderList(state: State, ctx: GuildCtx) {
	const t = ctx.t.quickrank.panel;
	const n = state.ranks.length;
	const back = button<Msg>({
		label: ctx.t.framework.allSettings,
		on: { t: "settings" },
	});
	const add = button<Msg>({
		label: t.addRank,
		emoji: "➕",
		style: "primary",
		on: { t: "new" },
	});
	const undo = state.deleted
		? [
				section<Msg>(
					[t.deleted(roleMention(state.deleted.role))],
					button({
						label: t.undo,
						emoji: "↩️",
						on: { t: "restore" },
					}),
				),
			]
		: [];
	if (!n)
		// the empty panel starts the setup: one rank, or many at once
		return layout<Msg>([
			row<Msg>(back),
			areaHeading(ctx.t, quickrankArea, t.count(0)),
			...undo,
			container<Msg>({}, [
				textBlock(t.empty),
				row<Msg>(add),
				...addManyPart(ctx.t),
			]),
			whoPart(state, ctx.t),
		]);
	const list = cardList<Rank, Msg>(ctx.t, {
		items: state.ranks,
		page: state.page ?? 1,
		card: (r) => card(ctx, r),
		pageTo: (to) => ({ t: "page", to }),
		jump: {
			placeholder: t.jump,
			label: (r) => rankLabel(ctx, r),
			on: { t: "jump" },
		},
		empty: { things: t.ranksWord },
	});
	return layout<Msg>([
		row<Msg>(back, add),
		areaHeading(ctx.t, quickrankArea, t.count(n)),
		...list.blocks,
		...undo,
		whoPart(state, ctx.t),
	]);
}

// ---------------------------------------------------------------- the rank page

/** The rank as a sentence: what it gives and every way to give it. */
function sentence(ctx: GuildCtx, d: Draft): Text {
	const t = ctx.t;
	const said = t.quickrank.panel;
	if (!d.role) return said.chooseRole;
	const role = roleMention(d.role);
	const gives = d.gives.length
		? said.givesWith(role, roleList(t, d.gives))
		: role;
	const ways = [
		said.fromMessage,
		...(d.emoji ? [said.byReacting(emojiText(ctx, d.emoji))] : []),
		...(d.names.length
			? [
					said.withRank(
						slashMention("rank"),
						textList(
							t,
							d.names.map((n) => code(n)),
						),
					),
				]
			: []),
		...(d.time !== undefined ? [said.forTime(under(t, d.time))] : []),
	];
	return said.sentence(gives, textList(t, ways));
}

/** The rank's role, and the roles it also gives. */
function roleParts(t: Catalog, d: Draft) {
	const said = t.quickrank.panel;
	return [
		textBlock(said.roleHeading),
		row<Msg>(
			roleSelect<Msg>({
				placeholder: said.chooseARole,
				defaults: d.role ? [d.role] : [],
				on: { t: "set", part: "role", values: [] },
			}),
		),
		textBlock(said.alsoGivesHeading),
		row<Msg>(
			roleSelect<Msg>({
				placeholder: said.nothingElse,
				min: 0,
				max: 10,
				defaults: d.gives,
				on: { t: "set", part: "gives", values: [] },
			}),
		),
	];
}

/**
 * The rank's emoji: a menu of the server's own emojis (the rank's own first when the menu
 * doesn't list it), and "Type an emoji…" for any other.
 */
function emojiPart(ctx: GuildCtx, d: Draft, state: State) {
	const said = ctx.t.quickrank.panel;
	const listed = state.emojis ?? [];
	const own =
		d.emoji !== undefined && !listed.some((e) => e.id === d.emoji)
			? [d.emoji]
			: [];
	const options = [
		...own.map((emoji) => ({
			label: userPlain(plainEmoji(ctx, emoji)),
			value: emoji,
			emoji,
			default: true,
		})),
		...listed.slice(0, MAX_MENU_EMOJIS - own.length).map((e) => ({
			label: userPlain(`:${e.name}:`),
			value: e.id,
			emoji: e.id,
			default: e.id === d.emoji,
		})),
	];
	return [
		textBlock(said.emojiHeading),
		row<Msg>(
			select<Msg>({
				placeholder: said.noEmoji,
				options: [
					{
						label: said.noEmoji,
						value: NONE,
						default: d.emoji === undefined,
					},
					...options,
					typeEmojiOption(ctx.t, state.unlisted ?? 0),
				],
				on: { t: "set", part: "emoji", values: [] },
			}),
		),
	];
}

/** An emoji as a menu option's label shows it: a unicode one, or a custom one's `:name:`. */
function plainEmoji(ctx: GuildCtx, emoji: string): string {
	if (!/^\d+$/.test(emoji)) return emoji;
	return `:${ctx.guilds.emoji(ctx.guild.id, emoji)?.name ?? "emoji"}:`;
}

/** The rank's time: a menu, or Custom… to type one; none chosen while a time typed is wrong. */
function timePart(t: Catalog, d: Draft) {
	const said = t.quickrank.panel;
	const times = timesWith(TIMES, d.time);
	const typed = timeProblem(t, d);
	const chosen = (ms: number | undefined) => !typed && ms === d.time;
	return [
		textBlock(said.timeHeading),
		row<Msg>(
			select<Msg>({
				placeholder: said.noTime,
				options: [
					{
						label: said.noTime,
						value: NONE,
						default: chosen(undefined),
					},
					...times.map((ms) => ({
						label: said.underOption(
							t.framework.format.duration(ms),
						),
						value: String(ms),
						default: chosen(ms),
					})),
					customTimeOption(t, said.customExample),
				],
				on: { t: "set", part: "time", values: [] },
			}),
		),
		...(typed ? [textBlock(said.problem(typed))] : []),
	];
}

function renderDraft(d: Draft, state: State, ctx: GuildCtx) {
	const said = ctx.t.quickrank.panel;
	const changes = editing(d);
	const trouble = d.role ? rankProblem(ctx, d) : undefined;
	const typed = typedProblems(ctx.t, state.ranks, d).length > 0;
	const names = namesProblems(ctx.t, state.ranks, d);
	return layout<Msg>([
		row<Msg>(
			button({ label: said.cancel, on: { t: "cancel" } }),
			...(changes === undefined
				? []
				: [
						button<Msg>({
							label: said.deleteRank,
							style: "danger",
							on: { t: "delete", role: changes },
						}),
					]),
		),
		textBlock(
			changes === undefined
				? said.newRank
				: said.changeRank(roleMention(changes)),
		),
		container<Msg>({}, [
			...roleParts(ctx.t, d),
			...emojiPart(ctx, d, state),
			...timePart(ctx.t, d),
			section<Msg>(
				[
					said.names(
						d.names.map((n) => code(n)),
						slashMention("rank"),
					),
				],
				button({ label: said.change, on: { t: "names" } }),
			),
			// one block for them all, however many names have a problem
			...(names.length
				? [
						textBlock(
							joinText(
								names.map((p) => said.problem(p)),
								"\n",
							),
						),
					]
				: []),
		]),
		container<Msg>(
			{
				accent:
					trouble || typed
						? ACCENT.warning
						: d.role
							? ACCENT.on
							: undefined,
			},
			[
				textBlock(sentence(ctx, d)),
				...(trouble ? [textBlock(trouble)] : []),
			],
		),
		row<Msg>(
			button({
				label:
					changes === undefined ? said.addTheRank : said.saveChanges,
				style: "success",
				disabled: !d.role,
				on: { t: "save" },
			}),
		),
		// a new rank's page offers many at once too
		...(changes === undefined
			? [container<Msg>({}, addManyPart(ctx.t))]
			: []),
	]);
}

function render(state: State, ctx: GuildCtx) {
	const d = draftOf(state);
	return d ? renderDraft(d, state, ctx) : renderList(state, ctx);
}

// ---------------------------------------------------------------- forms

function namesForm(t: Catalog, d: Draft) {
	const form = t.quickrank.panel.namesForm;
	return modal<Msg>({
		title: form.title,
		items: [
			labelled({
				label: form.label,
				description: form.description,
				key: "names",
				input: textInput({
					style: "paragraph",
					placeholder: form.placeholder,
					required: false,
					maxLength: 500,
					value: d.names.join("\n"),
				}),
			}),
		],
		on: { t: "names" },
	});
}

function customForm(t: Catalog, d: Draft) {
	const form = t.quickrank.panel.timeForm;
	return modal<Msg>({
		title: form.title,
		items: [
			labelled({
				label: form.label,
				description: form.description,
				key: "time",
				input: textInput({
					maxLength: 50,
					...(d.timeTyped !== undefined
						? { value: d.timeTyped }
						: d.time === undefined
							? {}
							: {
									value: plainOf(
										t.framework.format.duration(d.time),
									),
								}),
				}),
			}),
		],
		on: { t: "custom" },
	});
}

// ---------------------------------------------------------------- answering

async function loadPanelState(
	ctx: GuildCtx,
	more: { draft?: Draft; deleted?: Rank; page?: number } = {},
): Promise<State> {
	const guildId = ctx.guild.id;
	const config = await loadQuickrankConfig(guildId);
	const unlisted = unlistedEmojis(ctx);
	return {
		ranks: ranksOf(ctx.guilds, guildId, config),
		managerRoles: config.managerRoles,
		emojis: serverEmojis(ctx),
		...(unlisted ? { unlisted } : {}),
		...more,
	};
}

/** Why the presser can't make `id` a rank, or a role a rank gives; undefined if they can. */
function whyNotRankable(ctx: GuildCtx, id: RoleId): Text | undefined {
	const guildId = ctx.guild.id;
	const said = ctx.t.quickrank.panel;
	const role = ctx.guilds.role(guildId, id);
	if (id === everyoneRole(guildId)) return said.everyone;
	if (role?.managed) return said.managed(roleMention(id));
	const can = canManageRole(ctx, id, "runner");
	if (can === "permission") return said.youNeedManageRoles;
	if (can === "position") return said.aboveYours(roleMention(id));
	return undefined;
}

/**
 * Makes each role a rank named after it (lower case), with the server emoji of the same
 * name when it's free. Roles that are ranks already are left as they are.
 */
async function addMany(ctx: GuildCtx, ids: RoleId[]) {
	const guildId = ctx.guild.id;
	for (const id of ids) {
		const no = whyNotRankable(ctx, id);
		if (no) return { response: warning(no) };
	}
	// every emoji of the server, not only the ones the emoji menu lists
	const emojis = ctx.guilds.emojis(guildId);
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
			const emoji = bareName(name)
				? emojis.find(
						(e) =>
							bareName(e.name) === bareName(name) &&
							!Object.hasOwn(config.byEmoji, e.id),
					)
				: undefined;
			if (emoji) config.byEmoji[emoji.id] = id;
			if (!named && !emoji) unnamed.push(id);
		}
	});
	const said = ctx.t.quickrank.panel;
	const notes = [
		...(skipped.length
			? [said.ranksAlready(skipped.length, roleList(ctx.t, skipped))]
			: []),
		...(unnamed.length
			? [said.nameTaken(unnamed.length, roleList(ctx.t, unnamed))]
			: []),
	];
	return {
		state: await loadPanelState(ctx),
		...(notes.length
			? {
					response: reply(joinText(notes, "\n"), {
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
	emoji: "j",
	restore: "u",
	page: "p",
	jump: "k",
} as const;
const PARTS: Part[] = ["role", "emoji", "time", "gives"];
const PLAIN = [
	"settings",
	"new",
	"cancel",
	"save",
	"names",
	"custom",
	"emoji",
	"restore",
] as const;

/** One of the draft's menus: its role, the roles it also gives, its emoji or its time. */
async function setPart(
	ctx: GuildCtx,
	state: State,
	d: Draft,
	part: Part,
	v: string[],
): Promise<Update<State, Msg>> {
	switch (part) {
		case "role": {
			const role = ctx.input?.roles()[0];
			if (!role) return {};
			const no = whyNotRankable(ctx, role);
			if (no) return { response: warning(no) };
			if (role !== editing(d) && state.ranks.some((r) => r.role === role))
				// a new rank's role that is a rank already: that rank's page instead
				return isChange(d)
					? {
							response: warning(
								ctx.t.quickrank.panel.rankAlready(
									roleMention(role),
								),
							),
						}
					: await editRank(ctx, role, state.page);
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
			if (id === TYPE_EMOJI)
				return { modal: emojiForm<Msg>(ctx.t, { on: { t: "emoji" } }) };
			if (!id || id === NONE)
				return withDraft(state, d, { emoji: undefined });
			return setEmoji(ctx, state, d, id);
		}
		case "time": {
			if (v[0] === CUSTOM_TIME) return { modal: customForm(ctx.t, d) };
			if (!v[0] || v[0] === NONE)
				return withDraft(state, d, {
					time: undefined,
					timeTyped: undefined,
				});
			const ms = pickedTime(v[0]);
			return ms
				? withDraft(state, d, { time: ms, timeTyped: undefined })
				: {};
		}
	}
}

/** The rank's emoji, unless another rank has it or it is the ✅ that confirms a ranking. */
function setEmoji(
	ctx: GuildCtx,
	state: State,
	d: Draft,
	emoji: string,
): Update<State, Msg> {
	const said = ctx.t.quickrank.panel;
	if (emoji === CONFIRM_EMOJI)
		return { response: warning(said.confirmEmoji(CONFIRM_EMOJI)) };
	const taken = state.ranks.find(
		(r) => r.emoji === emoji && r.role !== editing(d),
	);
	if (taken)
		return {
			response: warning(
				said.emojiTaken(emojiText(ctx, emoji), roleMention(taken.role)),
			),
		};
	return withDraft(state, d, { emoji });
}

/** "Type an emoji…": the emoji typed in its form. */
function setTypedEmoji(
	ctx: GuildCtx,
	state: State,
	d: Draft,
): Update<State, Msg> {
	const typed = typedEmoji(ctx, ctx.input?.text(EMOJI_FIELD) ?? "");
	if ("problem" in typed) return { response: warning(typed.problem) };
	return setEmoji(ctx, state, d, typed.emoji);
}

/**
 * The names form: opens it, then sets the names typed, problems and all (named in the
 * answer and on the page, where they keep the rank from being saved).
 */
function setNames(ctx: GuildCtx, state: State, d: Draft): Update<State, Msg> {
	// the Change button opens the form; the form's answer comes back here
	if (!ctx.input?.fields.has("names")) return { modal: namesForm(ctx.t, d) };
	const names = [
		...new Set(
			ctx.input
				.text("names")
				.split("\n")
				.map((n) => n.trim())
				.filter((n) => n),
		),
	];
	const next = withDraft(state, d, { names });
	const problems = namesProblems(ctx.t, state.ranks, next.state.draft);
	return problems.length
		? { ...next, response: keptWith(ctx.t, problems) }
		: next;
}

/**
 * The Custom… form's answer: a time of at least a second, or the text typed kept as it is
 * when it isn't one (named in the answer and on the page). A blank one changes nothing.
 */
function setCustomTime(
	ctx: GuildCtx,
	state: State,
	d: Draft,
): Update<State, Msg> {
	const text = ctx.input?.text("time") ?? "";
	const ms = customTime(text);
	if (ms !== undefined)
		return withDraft(state, d, { time: ms, timeTyped: undefined });
	if (!text.trim())
		return {
			response: warning(ctx.t.quickrank.panel.cantReadTime(code(text))),
		};
	const next = withDraft(state, d, { timeTyped: text });
	return {
		...next,
		response: keptWith(ctx.t, [timeProblem(ctx.t, next.state.draft)!]),
	};
}

/** Edit: the rank page for a rank, read again (it may be gone). */
async function editRank(
	ctx: GuildCtx,
	role: RoleId,
	page: number | undefined,
): Promise<Update<State, Msg>> {
	const fresh = await loadPanelState(ctx, page ? { page } : {});
	const r = fresh.ranks.find((x) => x.role === role);
	if (!r)
		return {
			state: fresh,
			response: deletedAlready(ctx.t, ctx.t.quickrank.panel.rankWord),
		};
	const draft = { ...r, editing: r.role };
	return { state: { ...fresh, draft } };
}

/** Who can give ranks: sets the quickrank roles (none: only Manage Roles). */
async function setManagerRoles(
	ctx: GuildCtx,
	roles: RoleId[],
): Promise<Update<State, Msg>> {
	if (roles.length) {
		// whoever sets them must be able to give every rank they let others give, and what
		// they also give: the stored ranks (another panel may have added one since this one
		// was drawn)
		const config = await loadQuickrankConfig(ctx.guild.id);
		for (const id of withAlsoGiven([...rankRoleIds(config)], config)) {
			const no = whyNotRankable(ctx, id);
			if (no) return { response: warning(no) };
		}
	}
	await updateQuickrankConfig(ctx.guild.id, (config) => {
		config.managerRoles = roles;
	});
	return { state: await loadPanelState(ctx) };
}

/** Delete this rank: deleted at once, and the list offers Undo. */
async function deleteRank(
	ctx: GuildCtx,
	role: RoleId,
	page: number | undefined,
): Promise<Update<State, Msg>> {
	const deleted = await updateQuickrankConfig(ctx.guild.id, (config) => {
		const rank = ranksOf(ctx.guilds, ctx.guild.id, config).find(
			(r) => r.role === role,
		);
		removeRank(config, role);
		return rank;
	});
	return {
		state: await loadPanelState(ctx, {
			...(deleted ? { deleted } : {}),
			...(page ? { page } : {}),
		}),
	};
}

/**
 * Undo: the rank Delete this rank deleted, as it was, unless its role, a name or its emoji
 * has become another rank's meanwhile (the answer says which).
 */
async function restoreRank(
	ctx: GuildCtx,
	rank: Rank,
): Promise<Update<State, Msg>> {
	const said = ctx.t.quickrank.panel;
	for (const id of [rank.role, ...rank.gives]) {
		const no = whyNotRankable(ctx, id);
		if (no) return { response: warning(no) };
	}
	const problem = await updateQuickrankConfig(ctx.guild.id, (config) => {
		const ranks = ranksOf(ctx.guilds, ctx.guild.id, config);
		if (ranks.some((r) => r.role === rank.role))
			return said.rankAlready(roleMention(rank.role));
		const names = namesProblems(ctx.t, ranks, rank);
		if (names.length) return joinText(names, "\n");
		const taken = ranks.find((r) => r.emoji && r.emoji === rank.emoji);
		if (taken && rank.emoji)
			return said.emojiTaken(
				emojiText(ctx, rank.emoji),
				roleMention(taken.role),
			);
		saveRank(config, rank);
		return undefined;
	});
	return {
		state: await loadPanelState(ctx),
		...(problem ? { response: warning(problem) } : {}),
	};
}

/**
 * Saves the draft as a rank (replacing the one it edits), unless what was typed has a
 * problem: then the page is drawn again with the ranks as stored now, and the answer names it.
 */
async function saveDraft(
	ctx: GuildCtx,
	d: Draft,
	page: number | undefined,
): Promise<Update<State, Msg>> {
	for (const id of [d.role, ...d.gives]) {
		const no = whyNotRankable(ctx, id);
		if (no) return { response: warning(no) };
	}
	const fresh = await loadPanelState(ctx, { draft: d });
	const problems = typedProblems(ctx.t, fresh.ranks, d);
	if (problems.length)
		return {
			state: fresh,
			response: warning(joinText(problems, "\n")),
		};
	const { timeTyped: _, ...rank } = d;
	await updateQuickrankConfig(ctx.guild.id, (config) =>
		saveRank(config, rank, editing(d)),
	);
	return { state: await loadPanelState(ctx, page ? { page } : {}) };
}

export const quickrankPanel = element<State, Msg, InServer>({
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
			case "page":
				return [TAG.page, String(msg.to)];
			case "jump":
				// the chosen value comes after it
				return [TAG.jump];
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
			case TAG.page:
				return a && /^\d+$/.test(a)
					? { t: "page", to: Number(a) }
					: undefined;
			case TAG.jump:
				return a === undefined
					? { t: "jump" }
					: { t: "jump", value: a };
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
		const d = draftOf(state);
		switch (msg.t) {
			case "settings":
				return { response: await openSettings(ctx) };
			case "many":
				return await addMany(ctx, ctx.input?.roles() ?? []);
			case "new":
				return {
					state: await loadPanelState(ctx, {
						draft: { role: NO_ROLE, names: [], gives: [] },
						...(state.page ? { page: state.page } : {}),
					}),
				};
			case "edit":
				return await editRank(ctx, msg.role, state.page);
			case "cancel":
				return {
					state: await loadPanelState(
						ctx,
						state.page ? { page: state.page } : {},
					),
				};
			case "delete":
				return await deleteRank(ctx, msg.role, state.page);
			case "page":
				return { state: { ...state, page: msg.to } };
			case "jump": {
				const page = jumpPage(msg.value);
				return page ? { state: { ...state, page } } : {};
			}
			case "restore":
				return state.deleted
					? await restoreRank(ctx, state.deleted)
					: {};
			case "manager":
				return await setManagerRoles(ctx, ctx.input?.roles() ?? []);
			case "set":
				return d
					? await setPart(ctx, state, d, msg.part, msg.values)
					: {};
			case "names":
				return d ? setNames(ctx, state, d) : {};
			case "custom":
				return d ? setCustomTime(ctx, state, d) : {};
			case "emoji":
				return d ? setTypedEmoji(ctx, state, d) : {};
			case "save":
				return d?.role ? await saveDraft(ctx, d, state.page) : {};
		}
	},
});

export const quickrankCommand: Command = command({
	name: "quickrank",
	docs: {
		// the guide is /help/quickrank
		path: "/help/quickrank/panel",
		description: (t) => t.quickrank.panel.command.description,
		slashDescription: (t) => t.quickrank.panel.command.slashDescription,
		examples: [],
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
async function quickrankPage(ctx: GuildCtx): Promise<Response> {
	return quickrankPanel.swapIn(ctx, await loadPanelState(ctx));
}

async function quickrankSummary(ctx: GuildCtx): Promise<Plain> {
	const guildId = ctx.guild.id;
	const count = ranksOf(
		ctx.guilds,
		guildId,
		await loadQuickrankConfig(guildId),
	).length;
	return ctx.t.quickrank.panel.summary(count);
}

/** Its part of /settings. */
export const quickrankArea: SettingsArea = {
	id: "quickrank",
	tag: "q",
	icon: "⭐",
	name: (t) => t.quickrank.panel.area.name,
	order: 30,
	open: quickrankPage,
	summary: quickrankSummary,
};
