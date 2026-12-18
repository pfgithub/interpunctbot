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
	areaHeading,
	settingsBackRow,
	type SettingsArea,
	ACCENT,
	button,
	canManageRole,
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
	separator,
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
	| { t: "many" };

const TIMES = [5, 10, 15, 20, 30, 60].map((m) => m * MINUTE);

/**
 * A custom emoji by its id, with its name where the panel has it (else a stand-in name,
 * which Discord doesn't show).
 */
const emojiText = (id: string, emojis: readonly Emoji[] = []) =>
	userMarkdown(
		customEmojiMarkup(
			emojis.find((e) => e.id === id) ?? { id, name: "emoji" },
		),
	);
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

function card(ctx: GuildCtx, r: Rank, emojis: readonly Emoji[]) {
	const t = ctx.t.quickrank.panel;
	const ways = [
		...(r.emoji ? [emojiText(r.emoji, emojis)] : []),
		...r.names.map((n) => code(n)),
		...(r.time !== undefined ? [under(ctx.t, r.time)] : []),
	];
	const lines = [
		t.card(roleMention(r.role), ways),
		...(r.gives.length ? [t.cardGives(roleList(ctx.t, r.gives))] : []),
	];
	const trouble = rankProblem(ctx, r);
	return [
		section<Msg>(
			[joinText(lines, "\n")],
			button({ label: t.edit, on: { t: "edit", role: r.role } }),
		),
		...(trouble ? [textBlock(trouble)] : []),
	];
}

function renderList(state: State, ctx: GuildCtx) {
	const t = ctx.t.quickrank.panel;
	const n = state.ranks.length;
	const broken = state.ranks.some((r) => rankProblem(ctx, r));
	return layout<Msg>([
		settingsBackRow<Msg>(ctx.t, { t: "settings" }),
		container<Msg>(
			{ accent: broken ? ACCENT.warning : n ? ACCENT.on : undefined },
			[
				areaHeading(ctx.t, quickrankArea, t.count(n)),
				...(n
					? state.ranks.flatMap((r) =>
							card(ctx, r, state.emojis ?? []),
						)
					: [textBlock(t.empty)]),
			],
		),
		container<Msg>({}, [
			textBlock(t.whoCanRank),
			row<Msg>(
				roleSelect<Msg>({
					placeholder: t.onlyManageRoles,
					min: 0,
					max: 1,
					defaults: state.managerRole ? [state.managerRole] : [],
					on: { t: "manager" },
				}),
			),
			separator(),
			textBlock(t.howToGive),
		]),
		row<Msg>(
			button({
				label: t.addRank,
				emoji: "➕",
				style: "primary",
				on: { t: "new" },
			}),
		),
		container<Msg>({}, [
			textBlock(t.addMany),
			row<Msg>(
				roleSelect<Msg>({
					placeholder: t.chooseRoles,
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
function sentence(t: Catalog, d: Draft, emojis: readonly Emoji[]): Text {
	const said = t.quickrank.panel;
	if (!d.role) return said.chooseRole;
	const role = roleMention(d.role);
	const gives = d.gives.length
		? said.givesWith(role, roleList(t, d.gives))
		: role;
	const ways = [
		said.fromMessage,
		...(d.emoji ? [said.byReacting(emojiText(d.emoji, emojis))] : []),
		...(d.names.length
			? [
					said.withRank(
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

/** The rank's emoji: a menu of the server's own emojis. */
function emojiPart(t: Catalog, d: Draft, emojis: readonly Emoji[]) {
	const said = t.quickrank.panel;
	return [
		textBlock(said.emojiHeading),
		row<Msg>(
			select<Msg>({
				placeholder: emojis.length ? said.noEmoji : said.noServerEmojis,
				disabled: !emojis.length,
				options: [
					{
						label: said.noEmoji,
						value: NONE,
						default: d.emoji === undefined,
					},
					...emojis.map((e) => ({
						label: userPlain(`:${e.name}:`),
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
	const emojis = state.emojis ?? [];
	const trouble = d.role ? rankProblem(ctx, d) : undefined;
	const typed = typedProblems(ctx.t, state.ranks, d).length > 0;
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
			...emojiPart(ctx.t, d, emojis),
			...timePart(ctx.t, d),
			section<Msg>(
				[said.names(d.names.map((n) => code(n)))],
				button({ label: said.change, on: { t: "names" } }),
			),
			...namesProblems(ctx.t, state.ranks, d).map((p) =>
				textBlock(said.problem(p)),
			),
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
				textBlock(sentence(ctx.t, d, emojis)),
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
	more: { draft?: Draft } = {},
): Promise<State> {
	const guildId = ctx.guild.id;
	const config = await loadQuickrankConfig(guildId);
	return {
		ranks: ranksOf(ctx.guilds, guildId, config),
		...(config.managerRole ? { managerRole: config.managerRole } : {}),
		emojis: serverEmojis(ctx),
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
} as const;
const PARTS: Part[] = ["role", "emoji", "time", "gives"];
const PLAIN = ["settings", "new", "cancel", "save", "names", "custom"] as const;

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
			const role = ctx.input?.roles()[0];
			if (!role) return {};
			const no = whyNotRankable(ctx, role);
			if (no) return { response: warning(no) };
			if (role !== editing(d) && state.ranks.some((r) => r.role === role))
				return {
					response: warning(
						ctx.t.quickrank.panel.rankAlready(roleMention(role)),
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
						ctx.t.quickrank.panel.emojiTaken(
							emojiText(id, state.emojis),
							roleMention(taken.role),
						),
					),
				};
			return withDraft(state, d, { emoji: id });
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
): Promise<Update<State, Msg>> {
	const fresh = await loadPanelState(ctx);
	const r = fresh.ranks.find((x) => x.role === role);
	if (!r)
		return {
			state: fresh,
			response: deletedAlready(ctx.t, ctx.t.quickrank.panel.rankWord),
		};
	const page = { ...fresh, draft: { ...r, editing: r.role } };
	return { state: page };
}

/** Who can give ranks: sets or clears the quickrank role. */
async function setManagerRole(
	ctx: GuildCtx,
	role: RoleId | undefined,
): Promise<Update<State, Msg>> {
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

/**
 * Saves the draft as a rank (replacing the one it edits), unless what was typed has a
 * problem: then the page is drawn again with the ranks as stored now, and the answer names it.
 */
async function saveDraft(ctx: GuildCtx, d: Draft): Promise<Update<State, Msg>> {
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
	return { state: await loadPanelState(ctx) };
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
				return { response: await openSettings(ctx) };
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
		description: (t) => t.quickrank.panel.command.description,
		slashDescription: (t) => t.quickrank.panel.command.slashDescription,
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
