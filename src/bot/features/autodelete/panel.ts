// `/autodelete` (or `ip!autodelete`): a private panel of the server's autodelete rules.
//
// Each rule is a card: where, after how long, which messages, and an Edit button; green
// when it works, orange with what's wrong when inter·punct can't delete there. A channel
// menu at the top shows only the rules that delete in one channel.
//
// "Add a rule" and Edit open the same page, one block per part of a delete rule: where
// (channels or categories, or every channel), from whom (users, bots or roles, or anyone),
// which messages (every one, chat without links or files, or starting with some text),
// after how long (a menu, or Custom… to type a time), and whose messages to keep. With
// channels chosen, a menu says whether the rule also deletes in their threads and in the
// channels of a chosen category. Below them the rule reads as a sentence. Rules the page
// can't show (inert, or only for some roles' members) open a page that can only delete them.
//
// Publishing (/autopublish, or the list's Publish announcements, shown where the server has
// an announcement channel): a page with one menu of the announcement channels whose new
// messages are published to the servers following them, saved as it's changed. Each
// channel is a publish rule, stored with the delete rules; its card's Edit opens the page.

import { hasPermissions } from "../../../lib/permissions";
import { openSettings } from "../settings";
import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	type AutodeleteRule,
	DELETE_PARTS,
	RULE,
	MAX_AFTER_MS,
	MAX_PREFIXES,
	addRule,
	loadRules,
	removeRule,
	replaceRule,
	restoreRule,
	saveRuleDisabled,
} from "./storage";
import { botCanDeleteIn, publishProblem } from "./apply-rules";
import {
	channelList,
	messagesText,
	prefixList,
	roleList,
	ruleSentence,
	whoText,
} from "./format-rule";
import {
	collapsible,
	elementPageButtons,
	itemCard,
	overflowMenu,
	pageOf,
	code,
	areaHeader,
	type SettingsArea,
	ACCENT,
	button,
	type Catalog,
	channelMention,
	channelSelect,
	command,
	type Command,
	container,
	type Ctx,
	element,
	type GuildCtx,
	type InServer,
	joinText,
	labelled,
	layout,
	mention,
	mentionableSelect,
	modal,
	type Plain,
	type Response,
	roleSelect,
	row,
	section,
	select,
	type Select,
	type Text,
	textBlock,
	textInput,
	type Update,
	userPlain,
	warning,
	CUSTOM_TIME,
	customTime,
	customTimeOption,
	deletedAlready,
	pickedTime,
	timesWith,
	withDraft,
} from "../../framework";
import type { ChannelId } from "../../../lib/snowflake";
import {
	absent,
	arrayOf,
	literal,
	number,
	object,
	oneOf,
	snowflake,
	string,
	type Check,
	type Infer,
} from "../../../db/stored-json";
import { DAY, HOUR, MINUTE, SECOND, WEEK } from "../../../lib/time-units";
import { plainOf } from "../../framework";

/**
 * A rule on the rule page: a delete rule's parts, its id once it is stored, and what was
 * typed in a form that can't be part of a rule, kept until it's fixed.
 */
const DRAFT = object(DELETE_PARTS, {
	id: number,
	/** the prefixes form's text when it has more than MAX_PREFIXES texts */
	prefixesTyped: string,
	/** the Custom… form's text when it isn't a time a rule can wait */
	afterTyped: string,
});
type Draft = Infer<typeof DRAFT>;

/** the fields every page has */
const PANEL = {
	/** the rules as last read (every press reads them again) */
	rules: arrayOf(RULE),
	page: number,
};
/** only the rules that delete in this channel */
const FILTER = { filter: snowflake.channel };
/** the rule page, open: a rule being made or changed */
const DRAFT_PAGE = object(
	{ ...PANEL, draft: DRAFT },
	{ ...FILTER, other: absent, publish: absent },
);
/** a rule that can only be deleted here (inert, for some roles' members) */
const OTHER_PAGE = object(
	{ ...PANEL, other: number },
	{ ...FILTER, draft: absent, publish: absent },
);
/** the publishing page */
const PUBLISH_PAGE = object(
	{ ...PANEL, publish: literal(true) },
	{ ...FILTER, draft: absent, other: absent },
);
/** the list */
const LIST = object(PANEL, {
	...FILTER,
	draft: absent,
	other: absent,
	publish: absent,
	/** the rule deleted last, for Undo, until the next press */
	deleted: RULE,
});
/** As stored (the elements table): the framework reads every stored state through it. */
const STATE: Check<State> = oneOf(DRAFT_PAGE, OTHER_PAGE, PUBLISH_PAGE, LIST);
/** The panel's state, any page: a press may open another. */
type State = Omit<Infer<typeof LIST>, "draft" | "other" | "publish"> & {
	draft?: Draft;
	other?: number;
	publish?: true;
};

/** The page the panel shows: a rule being made or changed, a rule to delete, publishing, or the list. */
type Open =
	| { page: "draft"; draft: Draft }
	| { page: "other"; rule: AutodeleteRule }
	| { page: "publish" }
	| { page: "list" };

function openPage(state: State): Open {
	if (state.draft) return { page: "draft", draft: state.draft };
	if (state.publish) return { page: "publish" };
	const rule = state.rules.find((r) => r.id === state.other);
	return rule ? { page: "other", rule } : { page: "list" };
}

type Part = "where" | "reach" | "from" | "which" | "after" | "keep";

type Msg =
	| { t: "settings" }
	| { t: "filter" }
	| { t: "page"; to: number }
	| { t: "new" }
	| { t: "edit"; id: number }
	| { t: "cancel" }
	| { t: "save" }
	| { t: "delete"; id: number }
	/** puts back the rule deleted last */
	| { t: "undo" }
	/** turns the rule being changed off or on again, saved at once */
	| { t: "toggle"; id: number }
	/** a part's menu; `values`: what was chosen */
	| { t: "set"; part: Part; values: string[] }
	| { t: "prefixes" }
	| { t: "custom" }
	/** the publishing page */
	| { t: "publish" }
	/** its menu of announcement channels (the values are read from ctx.input) */
	| { t: "publishIn" };

const PAGE = 5;

/** The texts a rule starts with that its page shows before "All 26 texts". */
const SHOWN_PREFIXES = 5;

const TIMES = [
	5 * SECOND,
	10 * SECOND,
	30 * SECOND,
	MINUTE,
	5 * MINUTE,
	15 * MINUTE,
	HOUR,
	6 * HOUR,
	DAY,
	WEEK,
];

/** Channels no message is sent right in: their messages are in their channels or posts. */
const HOLDS_NO_MESSAGES: readonly (ChannelType | undefined)[] = [
	ChannelType.GuildCategory,
	ChannelType.GuildForum,
	ChannelType.GuildMedia,
];

const WHERE_TYPES = [
	ChannelType.GuildText,
	ChannelType.GuildVoice,
	ChannelType.GuildAnnouncement,
	ChannelType.GuildForum,
	ChannelType.GuildCategory,
];

// ---------------------------------------------------------------- rules and drafts

const blank = (): Draft => ({
	channels: [],
	exactChannels: false,
	users: [],
	roles: [],
	messages: { type: "all" },
	afterMs: MINUTE,
	keepRoles: [],
	onlyRoles: [],
	disabled: false,
	pausedIn: [],
});

/** A rule as the page's parts; undefined for one the page can't show. */
function draftOf(r: AutodeleteRule): Draft | undefined {
	if (r.type !== "delete" || r.onlyRoles.length) return undefined;
	const { type: _, ...draft } = r;
	return draft;
}

/** The rule a draft saves; an edited rule starts unpaused. */
const ruleOf = ({ prefixesTyped: _p, afterTyped: _a, ...d }: Draft) => ({
	...d,
	type: "delete" as const,
	pausedIn: [],
});

/** A rule that would delete everything everyone says everywhere. */
const everything = (d: Draft) =>
	!d.channels.length &&
	!d.users.length &&
	!d.roles.length &&
	d.messages.type === "all";

/** The channels a rule acts in (categories as chosen); undefined: every channel. */
function channelsOf(r: AutodeleteRule): ChannelId[] | undefined {
	if (r.type === "publish") return [r.channel];
	if (r.type === "inert") return [];
	return r.channels.length ? r.channels : undefined;
}

function deletesIn(ctx: Ctx, r: AutodeleteRule, channel: ChannelId): boolean {
	const where = channelsOf(r);
	if (!where) return true;
	if (r.type === "delete" && r.exactChannels) return where.includes(channel);
	const category = ctx.guilds.channel(channel)?.categoryId;
	return where.includes(channel) || (!!category && where.includes(category));
}

/**
 * Why inter·punct can't delete where a rule deletes, or undefined: the channels where it
 * lacks the permission, and those where the rule is paused (pause.ts), as lines.
 */
function cantDeleteWarning(
	ctx: GuildCtx,
	where: ChannelId[] | undefined,
	paused: ChannelId[] = [],
): Text | undefined {
	const t = ctx.t;
	const bot = botMention(ctx);
	const cantNow = (c: ChannelId) => !botCanDeleteIn(ctx.guilds, c);
	const lines: Text[] = [];
	const cant = channelList(
		t,
		(where ?? []).filter((c) => cantNow(c) && !paused.includes(c)),
	);
	if (cant) lines.push(t.autodelete.panel.cantDelete(cant, bot));
	const stuck = channelList(t, paused.filter(cantNow));
	if (stuck) lines.push(t.autodelete.panel.pausedStuck(stuck, bot));
	const back = channelList(
		t,
		paused.filter((c) => !cantNow(c)),
	);
	if (back) lines.push(t.autodelete.panel.pausedBack(back));
	if (lines.length) return joinText(lines, "\n");
	if (!where) {
		const g = ctx.guild.id;
		if (
			hasPermissions(
				ctx.guilds.botGuildPermissions(g),
				P.ManageMessages,
			) === false
		)
			return t.autodelete.panel.cantDeleteMost(bot);
	}
	return undefined;
}

/**
 * Who to give a permission to: the bot's mention. Its id is known once its shard is ready,
 * and messages and interactions only come after that.
 */
function botMention(ctx: GuildCtx): Text {
	const id = ctx.guilds.botUserId;
	if (!id) throw new Error("the bot's own id isn't known yet");
	return mention({ user: id, ping: false });
}

/** Why inter·punct can't publish in a publish rule's channel, or undefined. */
function cantPublishWarning(
	ctx: GuildCtx,
	channel: ChannelId,
): Text | undefined {
	const problem = publishProblem(ctx.guilds, channel);
	const words = ctx.t.autodelete.panel;
	switch (problem) {
		case undefined:
			return undefined;
		case "gone":
			return words.publishGone;
		case "type":
			return words.notAnnouncement(channelMention(channel));
		case "permission":
			return words.cantPublish(channelMention(channel), botMention(ctx));
	}
}

/** What its card says can't work about a rule that's on, or undefined. */
function ruleProblem(ctx: GuildCtx, r: AutodeleteRule): Text | undefined {
	if (r.type === "inert" || r.disabled) return undefined;
	return r.type === "publish"
		? cantPublishWarning(ctx, r.channel)
		: cantDeleteWarning(ctx, channelsOf(r), r.pausedIn);
}

/** A rule's card: where and when, and which messages; with Edit on the list. */
function card(ctx: GuildCtx, r: AutodeleteRule, edit = true) {
	const t = ctx.t;
	const words = t.autodelete.panel;
	let head: Text;
	let sub: Text;
	if (r.type === "publish") {
		head = words.publishHead(channelMention(r.channel));
		sub = words.publishSub;
	} else if (r.type === "inert") {
		head = words.inertHead;
		sub = words.inertSub;
	} else {
		head = words.deleteHead(
			channelList(t, r.channels),
			t.framework.format.duration(r.afterMs),
		);
		sub = r.onlyRoles.length
			? words.onlyRoles
			: words.deleteSub(
					messagesText(t, r.messages, true),
					whoText(t, r),
					roleList(t, r.keepRoles),
					r.exactChannels && r.channels.length > 0,
				);
	}
	const disabled = r.type !== "inert" && r.disabled;
	const problem = ruleProblem(ctx, r);
	return itemCard<Msg>({
		text: words.card(head, sub, disabled),
		...(disabled && { state: "off" }),
		...(problem && { problem }),
		...(edit && {
			accessory: button<Msg>({
				label: words.edit,
				on: { t: "edit", id: r.id },
			}),
		}),
	});
}

// ---------------------------------------------------------------- the list

/** The delete rules the list shows: those that delete in the channel chosen, if one is. */
function shown(ctx: Ctx, state: State): AutodeleteRule[] {
	const rules = state.rules.filter((r) => r.type !== "publish");
	return state.filter
		? rules.filter((r) => deletesIn(ctx, r, state.filter!))
		: rules;
}

/** Publishing as one card: the channels, what keeps them from working; Edit opens its page. */
function publishCard(ctx: GuildCtx, rules: AutodeleteRule[]) {
	const words = ctx.t.autodelete.panel;
	const on = rules.filter((r) => r.type === "publish" && !r.disabled);
	const problems = on.flatMap((r) => {
		const p = r.type === "publish" && cantPublishWarning(ctx, r.channel);
		return p ? [p] : [];
	});
	const channels = channelList(
		ctx.t,
		rules.flatMap((r) => (r.type === "publish" ? [r.channel] : [])),
	);
	return itemCard<Msg>({
		text: words.publishCard(channels ?? joinText([], "")),
		...(!on.length && { state: "off" }),
		...(problems.length > 0 && { problem: joinText(problems, "\n") }),
		accessory: button<Msg>({ label: words.edit, on: { t: "publish" } }),
	});
}

function renderList(state: State, ctx: GuildCtx) {
	const rules = shown(ctx, state);
	// the state counts pages from 0
	const { items, page, pages } = pageOf(rules, state.page + 1, PAGE);
	const n = state.rules.filter((r) => r.type !== "publish").length;
	const published = publishes(state.rules);
	const words = ctx.t.autodelete.panel;
	const summary = state.filter
		? words.filtered(rules.length, n, channelMention(state.filter))
		: words.summaryText(rulesSummary(ctx, state.rules));
	return layout<Msg>([
		...areaHeader<Msg>(ctx.t, autodeleteArea, { t: "settings" }, summary),
		...(n >= 3 || state.filter
			? [
					row<Msg>(
						channelSelect<Msg>({
							placeholder: words.filterPlaceholder,
							min: 0,
							max: 1,
							defaults: state.filter ? [state.filter] : [],
							channelTypes: [
								ChannelType.GuildText,
								ChannelType.GuildVoice,
								ChannelType.GuildAnnouncement,
							],
							on: { t: "filter" },
						}),
					),
				]
			: []),
		...(state.deleted
			? [
					section<Msg>(
						words.deletedRule,
						button({
							label: words.undo,
							emoji: "↩️",
							on: { t: "undo" },
						}),
					),
				]
			: []),
		// publishing isn't by channel: not in a list filtered by one
		...(published.length && !state.filter
			? [publishCard(ctx, published)]
			: []),
		...items.map((r) => card(ctx, r)),
		...elementPageButtons<Msg>(ctx.t, page, pages, (to) => ({
			t: "page",
			to: to - 1,
		})),
		// below the rules: a new rule is added to the end of them
		row<Msg>(
			button({
				label: words.add,
				emoji: "➕",
				style: "primary",
				on: { t: "new" },
			}),
			// with publishing set up, its card's Edit opens the page
			...(!published.length &&
			ctx.guilds
				.guildChannels(ctx.guild.id)
				.some((c) => c.type === ChannelType.GuildAnnouncement)
				? [
						button<Msg>({
							label: words.publish,
							emoji: "📣",
							on: { t: "publish" },
						}),
					]
				: []),
		),
	]);
}

// ---------------------------------------------------------------- publishing

/** The publish rules, in the order they were added. */
const publishes = (rules: AutodeleteRule[]) =>
	rules.filter((r) => r.type === "publish");

/** The most channels the page's menu shows (Discord's limit on a menu's choices). */
const MAX_PUBLISHED = 25;

/** The publishing page: the announcement channels in one menu, saved as it changes. */
function renderPublish(state: State, ctx: GuildCtx) {
	const rules = publishes(state.rules);
	const channels = rules.map((r) => r.channel);
	const problems = rules.flatMap((r) => {
		if (r.disabled) return [];
		const p = cantPublishWarning(ctx, r.channel);
		return p ? [p] : [];
	});
	const words = ctx.t.autodelete.publish;
	const published = channelList(ctx.t, channels);
	return layout<Msg>([
		row<Msg>(button({ label: words.back, on: { t: "cancel" } })),
		textBlock(words.heading),
		container<Msg>(
			{
				accent: !channels.length
					? ACCENT.off
					: problems.length
						? ACCENT.warning
						: ACCENT.on,
			},
			[
				textBlock(
					published ? words.published(published) : words.nothing,
				),
				row<Msg>(
					channelSelect<Msg>({
						placeholder: words.placeholder,
						min: 0,
						max: MAX_PUBLISHED,
						defaults: channels.slice(0, MAX_PUBLISHED),
						channelTypes: [ChannelType.GuildAnnouncement],
						on: { t: "publishIn" },
					}),
				),
				...problems.map((p) => textBlock(p)),
			],
		),
	]);
}

/**
 * The publishing menu's answer: a rule for each channel chosen that has none, and the
 * rules of the channels the menu showed that aren't chosen any more deleted.
 */
async function setPublished(
	ctx: GuildCtx,
	state: State,
): Promise<Update<State, Msg>> {
	const guildId = ctx.guild.id;
	const chosen = (ctx.input?.channels() ?? []).filter((id) => {
		const c = ctx.guilds.channel(id);
		return (
			c?.guildId === guildId && c.type === ChannelType.GuildAnnouncement
		);
	});
	const before = publishes(await loadRules(guildId));
	const shownBefore = before.slice(0, MAX_PUBLISHED);
	for (const r of shownBefore)
		if (!chosen.includes(r.channel)) await removeRule(guildId, r.id);
	let limit: number | undefined;
	for (const channel of chosen) {
		if (before.some((r) => r.channel === channel)) continue;
		const added = await addRule(guildId, {
			type: "publish",
			channel,
			disabled: false,
		});
		if ("limit" in added) {
			limit = added.limit;
			break;
		}
	}
	const next = await reloaded(guildId, state);
	return limit === undefined
		? { state: next }
		: {
				state: next,
				response: warning(ctx.t.autodelete.ruleLimit(limit)),
			};
}

// ---------------------------------------------------------------- the rule page

/** One part of a rule: a heading, a hint, and its menu (all parts share one container). */
function part(t: Catalog, title: Plain, hint: Plain, menu: Select<Msg>) {
	return [textBlock(t.autodelete.draft.part(title, hint)), row<Msg>(menu)];
}

/**
 * Cancel; for a saved rule, a ⋯ menu beside it with Turn this rule off (or on) and Delete
 * this rule: both rare, and the menu's extra tap guards the delete.
 */
function draftTopRow(t: Catalog, d: Draft) {
	const id = d.id;
	const words = t.autodelete.draft;
	return row<Msg>(
		button({ label: words.cancel, on: { t: "cancel" } }),
		...(id === undefined
			? []
			: [
					overflowMenu<Msg>({
						items: [
							// saved at once, unlike the rest of the page: turning a rule off is quick
							{
								label: d.disabled
									? words.turnOn
									: words.turnOff,
								emoji: d.disabled ? "▶️" : "⏸️",
								on: { t: "toggle", id },
							},
							{
								label: words.delete,
								emoji: "🗑️",
								danger: true,
								on: { t: "delete", id },
							},
						],
					}),
				]),
	);
}

/** Where the rule deletes, and whose messages. */
function whereAndFromParts(t: Catalog, d: Draft) {
	const words = t.autodelete.draft;
	return [
		...part(
			t,
			words.where,
			words.whereHint,
			channelSelect<Msg>({
				placeholder: words.wherePlaceholder,
				min: 0,
				max: 25,
				defaults: d.channels,
				channelTypes: WHERE_TYPES,
				on: { t: "set", part: "where", values: [] },
			}),
		),
		...(d.channels.length ? [row<Msg>(reachMenu(t, d))] : []),
		...part(
			t,
			words.from,
			words.fromHint,
			mentionableSelect<Msg>({
				placeholder: words.fromPlaceholder,
				min: 0,
				max: 25,
				defaults: [
					...d.users.map((user) => ({ user })),
					...d.roles.map((role) => ({ role })),
				],
				on: { t: "set", part: "from", values: [] },
			}),
		),
	];
}

/** Whether the rule also deletes in its channels' threads and its categories' channels. */
function reachMenu(t: Catalog, d: Draft) {
	const words = t.autodelete.draft;
	return select<Msg>({
		placeholder: words.reachPlaceholder,
		options: [
			{
				label: words.nested,
				description: words.nestedDescription,
				value: "nested",
				default: !d.exactChannels,
			},
			{
				label: words.exact,
				description: words.exactDescription,
				value: "exact",
				default: d.exactChannels,
			},
		],
		on: { t: "set", part: "reach", values: [] },
	});
}

/** Channels the rule deletes nothing in: categories and forums, with only these channels. */
function exactProblem(ctx: GuildCtx, d: Draft): Text | undefined {
	if (!d.exactChannels) return undefined;
	const empty = d.channels.filter((id) =>
		HOLDS_NO_MESSAGES.includes(ctx.guilds.channel(id)?.type),
	);
	const list = channelList(ctx.t, empty);
	return list && ctx.t.autodelete.draft.exactNothing(list);
}

/** What was typed in the prefixes form, when it has more texts than a rule takes. */
function prefixesProblem(t: Catalog, d: Draft): Text | undefined {
	if (d.prefixesTyped === undefined || d.messages.type !== "prefix")
		return undefined;
	return t.autodelete.draft.tooManyTyped(
		MAX_PREFIXES,
		d.messages.prefixes.length,
	);
}

/** What was typed in the Custom… form, when it isn't a time a rule can wait. */
function afterProblem(t: Catalog, d: Draft): Text | undefined {
	if (d.afterTyped === undefined) return undefined;
	return customTime(d.afterTyped) === undefined
		? t.autodelete.draft.notATime(code(d.afterTyped))
		: t.autodelete.draft.tooLong;
}

/** What was typed on the rule page that keeps it from being saved. */
function typedProblems(t: Catalog, d: Draft): Text[] {
	return [prefixesProblem(t, d), afterProblem(t, d)].filter(
		(p): p is Text => p !== undefined,
	);
}

/** The answer to a form whose text has a problem: it's named, and kept on the page. */
const keptWith = (t: Catalog, problem: Text) =>
	warning(t.autodelete.draft.kept(problem));

/** Which messages: every one, chat only, or those starting with text (and Change). */
function whichMessagesPart(t: Catalog, d: Draft) {
	const prefixes =
		d.messages.type === "prefix" ? d.messages.prefixes : undefined;
	const words = t.autodelete.draft;
	const problem = prefixesProblem(t, d);
	return [
		textBlock(words.whichHeading),
		row<Msg>(
			select<Msg>({
				placeholder: words.whichPlaceholder,
				options: [
					{
						label: words.all,
						value: "all",
						default: d.messages.type === "all",
					},
					{
						label: words.chat,
						description: words.chatDescription,
						value: "chat",
						default: d.messages.type === "chat",
					},
					{
						label: words.prefix,
						description: prefixes
							? // the server's own texts
								userPlain(prefixes.join(" · ").slice(0, 100))
							: words.prefixDescription,
						value: "prefix",
						default: d.messages.type === "prefix",
					},
				],
				on: { t: "set", part: "which", values: [] },
			}),
		),
		...(prefixes
			? [
					section<Msg>(
						[
							words.startingWith(
								prefixList(t, prefixes, SHOWN_PREFIXES),
							),
						],
						button({ label: words.change, on: { t: "prefixes" } }),
					),
					// a long list is read once: it stays closed until opened
					...(prefixes.length > SHOWN_PREFIXES
						? [
								collapsible<Msg>({
									label: words.allTexts(prefixes.length),
									blocks: [
										textBlock(
											words.startingWith(
												prefixList(
													t,
													prefixes,
													MAX_PREFIXES,
												),
											),
										),
									],
								}),
							]
						: []),
				]
			: []),
		...(problem ? [textBlock(words.problem(problem))] : []),
	];
}

/**
 * After how long the rule deletes (none chosen while a time typed is wrong), and whose
 * messages it keeps.
 */
function afterAndKeepParts(t: Catalog, d: Draft) {
	const times = timesWith(TIMES, d.afterMs);
	const words = t.autodelete.draft;
	const problem = afterProblem(t, d);
	return [
		...part(
			t,
			words.after,
			words.afterHint,
			select<Msg>({
				placeholder: words.after,
				options: [
					...times.map((ms) => ({
						label: t.framework.format.duration(ms),
						value: String(ms),
						default: !problem && ms === d.afterMs,
					})),
					customTimeOption(t, words.customExample),
				],
				on: { t: "set", part: "after", values: [] },
			}),
		),
		...(problem ? [textBlock(words.problem(problem))] : []),
		...part(
			t,
			words.keep,
			words.keepHint,
			roleSelect<Msg>({
				placeholder: words.keepPlaceholder,
				min: 0,
				max: 25,
				defaults: d.keepRoles,
				on: { t: "set", part: "keep", values: [] },
			}),
		),
	];
}

/** The rule as a sentence, and what can't work about it; orange too while what was typed has a problem. */
function draftSummary(
	t: Catalog,
	d: Draft,
	problem: Text | undefined,
	typed: boolean,
) {
	return container<Msg>(
		{
			accent: d.disabled
				? ACCENT.off
				: problem || typed
					? ACCENT.warning
					: ACCENT.on,
		},
		[
			textBlock(ruleSentence(t, d, d.disabled)),
			...(problem ? [textBlock(problem)] : []),
		],
	);
}

function renderDraft(d: Draft, ctx: GuildCtx) {
	const t = ctx.t;
	const words = t.autodelete.draft;
	const problem = everything(d)
		? words.everything
		: (exactProblem(ctx, d) ??
			cantDeleteWarning(ctx, d.channels.length ? d.channels : undefined));
	const typed = typedProblems(t, d).length > 0;
	const id = d.id;
	return layout<Msg>([
		draftTopRow(t, d),
		textBlock(id === undefined ? words.newHeading : words.changeHeading),
		container<Msg>({}, [
			...whereAndFromParts(t, d),
			...whichMessagesPart(t, d),
			...afterAndKeepParts(t, d),
		]),
		draftSummary(t, d, problem, typed),
		row<Msg>(
			button({
				label: id === undefined ? words.addRule : words.save,
				style: "success",
				disabled: everything(d),
				on: { t: "save" },
			}),
		),
	]);
}

/** A rule the page can't show: only Delete changes it. */
function renderOther(r: AutodeleteRule, ctx: GuildCtx) {
	const words = ctx.t.autodelete.draft;
	return layout<Msg>([
		row<Msg>(
			button({ label: words.back, on: { t: "cancel" } }),
			button<Msg>({
				label: words.delete,
				style: "danger",
				on: { t: "delete", id: r.id },
			}),
		),
		card(ctx, r, false),
		textBlock(words.onlyDelete),
	]);
}

function render(state: State, ctx: GuildCtx) {
	const open = openPage(state);
	switch (open.page) {
		case "draft":
			return renderDraft(open.draft, ctx);
		case "other":
			return renderOther(open.rule, ctx);
		case "publish":
			return renderPublish(state, ctx);
		case "list":
			return renderList(state, ctx);
	}
}

// ---------------------------------------------------------------- forms

/** The most text the prefix form's box holds. */
const PREFIX_FORM_LENGTH = 1000;

function prefixForm(t: Catalog, d: Draft) {
	const words = t.autodelete.prefixForm;
	return modal<Msg>({
		title: words.title,
		items: [
			labelled({
				label: words.label,
				description: words.description,
				key: "prefixes",
				input: textInput({
					style: "paragraph",
					placeholder: words.placeholder,
					maxLength: PREFIX_FORM_LENGTH,
					...(d.prefixesTyped !== undefined
						? { value: d.prefixesTyped }
						: d.messages.type === "prefix"
							? { value: d.messages.prefixes.join("\n") }
							: {}),
				}),
			}),
		],
		on: { t: "prefixes" },
	});
}

function customForm(t: Catalog, d: Draft) {
	const words = t.autodelete.customForm;
	return modal<Msg>({
		title: words.title,
		items: [
			labelled({
				label: words.label,
				description: words.description,
				key: "after",
				input: textInput({
					value:
						d.afterTyped ??
						plainOf(t.framework.format.duration(d.afterMs)),
					maxLength: 50,
				}),
			}),
		],
		on: { t: "custom" },
	});
}

// ---------------------------------------------------------------- answering

const TAG = {
	settings: "a",
	filter: "f",
	page: "p",
	new: "n",
	edit: "e",
	cancel: "c",
	save: "s",
	delete: "d",
	toggle: "o",
	set: "v",
	prefixes: "x",
	custom: "t",
	publish: "u",
	publishIn: "i",
	undo: "z",
} as const;
const PARTS: Part[] = ["where", "reach", "from", "which", "after", "keep"];
const PLAIN = [
	"settings",
	"new",
	"cancel",
	"save",
	"prefixes",
	"custom",
	"publish",
	"publishIn",
	"undo",
] as const;
/** the presses on one rule: a rule's id after the tag */
const WITH_ID = ["edit", "delete", "toggle"] as const;

/** A page number or a rule's id from a custom_id part; undefined if it isn't one. */
function indexOf(text: string | undefined): number | undefined {
	const n = Number(text);
	return Number.isInteger(n) && n >= 0 ? n : undefined;
}

/** The panel with the rules read again, and `more` changed. */
async function reloaded(
	guildId: string,
	state: State,
	more: Partial<State> = {},
): Promise<State> {
	// Undo is for the press right after the delete
	const { deleted: _, ...rest } = state;
	return { ...rest, rules: await loadRules(guildId), ...more };
}

/** The list again (the rule page closed), with the rules read again. */
const backToList = (guildId: string, state: State, more: Partial<State> = {}) =>
	reloaded(guildId, state, {
		draft: undefined,
		other: undefined,
		publish: undefined,
		...more,
	});

/** The list again, and a warning that the rule is gone. */
async function ruleGone(
	ctx: GuildCtx,
	state: State,
): Promise<Update<State, Msg>> {
	return {
		state: await backToList(ctx.guild.id, state),
		response: deletedAlready(ctx.t, ctx.t.autodelete.draft.ruleWord),
	};
}

/** Edit: the rule page, the publishing page, or the page that can only delete it. */
async function editRule(
	ctx: GuildCtx,
	state: State,
	id: number,
): Promise<Update<State, Msg>> {
	const rules = await loadRules(ctx.guild.id);
	const r = rules.find((x) => x.id === id);
	if (!r) return await ruleGone(ctx, state);
	if (r.type === "publish")
		return { state: { ...state, rules, publish: true } };
	const draft = draftOf(r);
	return {
		state: draft
			? { ...state, rules, draft }
			: { ...state, rules, other: r.id },
	};
}

/** Turns the rule being changed off or on, saved at once. */
async function toggleRule(
	ctx: GuildCtx,
	state: State,
	d: Draft,
	id: number,
): Promise<Update<State, Msg>> {
	const guildId = ctx.guild.id;
	const off = !d.disabled;
	if (!(await saveRuleDisabled(guildId, id, off)))
		return await ruleGone(ctx, state);
	// the page keeps its unsaved changes; only on or off was saved
	return {
		state: {
			...(await reloaded(guildId, state)),
			draft: { ...d, disabled: off },
		},
	};
}

/** One of the rule page's menus: where, from whom, which messages, after how long, whose kept. */
function setPart(
	ctx: GuildCtx,
	state: State,
	d: Draft,
	menu: Part,
	v: string[],
): Update<State, Msg> {
	switch (menu) {
		case "where":
			return withDraft(state, d, {
				channels: ctx.input?.channels() ?? [],
			});
		case "reach":
			return withDraft(state, d, { exactChannels: v[0] === "exact" });
		case "keep":
			return withDraft(state, d, { keepRoles: ctx.input?.roles() ?? [] });
		case "from":
			return withDraft(
				state,
				d,
				ctx.input?.mentionables(
					(id) => !!ctx.guilds.role(ctx.guild.id, id),
				) ?? { roles: [], users: [] },
			);
		case "which":
			if (v[0] === "prefix")
				return d.messages.type === "prefix"
					? {}
					: { modal: prefixForm(ctx.t, d) };
			return withDraft(state, d, {
				messages: { type: v[0] === "chat" ? "chat" : "all" },
				prefixesTyped: undefined,
			});
		case "after": {
			if (v[0] === CUSTOM_TIME) return { modal: customForm(ctx.t, d) };
			const ms = pickedTime(v[0]);
			return ms
				? withDraft(state, d, { afterMs: ms, afterTyped: undefined })
				: {};
		}
	}
	return {};
}

/**
 * The prefixes form: opens it, then sets the texts typed (none: every message); more than
 * a rule takes are kept as typed, named in the answer and on the page.
 */
function setPrefixes(
	ctx: GuildCtx,
	state: State,
	d: Draft,
): Update<State, Msg> {
	// the Change button opens the form; the form's answer comes back here
	if (!ctx.input?.fields.has("prefixes")) {
		// a rule stored before the form's limits can hold more than the form shows
		if (
			d.prefixesTyped === undefined &&
			d.messages.type === "prefix" &&
			(d.messages.prefixes.length > MAX_PREFIXES ||
				d.messages.prefixes.join("\n").length > PREFIX_FORM_LENGTH)
		)
			return {
				response: warning(
					ctx.t.autodelete.draft.tooManyStored(
						d.messages.prefixes.length,
					),
				),
			};
		return { modal: prefixForm(ctx.t, d) };
	}
	const typed = ctx.input.text("prefixes");
	const prefixes = [
		...new Set(
			typed
				.split("\n")
				.map((p) => p.trim())
				.filter((p) => p),
		),
	];
	const next = withDraft(state, d, {
		messages: prefixes.length
			? { type: "prefix", prefixes }
			: { type: "all" },
		prefixesTyped: prefixes.length > MAX_PREFIXES ? typed : undefined,
	});
	const problem = prefixesProblem(ctx.t, next.state.draft);
	return problem ? { ...next, response: keptWith(ctx.t, problem) } : next;
}

/**
 * The Custom… form's answer: a time of at least a second and at most MAX_AFTER_MS, or the
 * text typed kept as it is when it isn't one (named in the answer and on the page). A blank
 * one changes nothing.
 */
function setCustomTime(
	ctx: GuildCtx,
	state: State,
	d: Draft,
): Update<State, Msg> {
	const text = ctx.input?.text("after") ?? "";
	const ms = customTime(text);
	if (ms !== undefined && ms <= MAX_AFTER_MS)
		return withDraft(state, d, { afterMs: ms, afterTyped: undefined });
	if (!text.trim())
		return {
			response: warning(ctx.t.autodelete.draft.notATime(code(text))),
		};
	const next = withDraft(state, d, { afterTyped: text });
	return {
		...next,
		response: keptWith(ctx.t, afterProblem(ctx.t, next.state.draft)!),
	};
}

/**
 * Adds the draft as a new rule (shown on the last page) or replaces the rule it changes;
 * while what was typed has a problem, says so instead.
 */
async function saveDraft(
	ctx: GuildCtx,
	state: State,
	d: Draft,
): Promise<Update<State, Msg>> {
	const problems = typedProblems(ctx.t, d);
	if (problems.length) return { response: warning(joinText(problems, "\n")) };
	const guildId = ctx.guild.id;
	const { id, ...parts } = d;
	if (id === undefined) {
		const added = await addRule(guildId, ruleOf(parts));
		if ("limit" in added)
			return {
				response: warning(ctx.t.autodelete.ruleLimit(added.limit)),
			};
	} else if (!(await replaceRule(guildId, { ...ruleOf(parts), id })))
		return await ruleGone(ctx, state);
	const next = await backToList(guildId, state);
	// a new rule is on the last page
	if (d.id === undefined)
		next.page = Math.max(0, Math.ceil(shown(ctx, next).length / PAGE) - 1);
	return { state: next };
}

/** Undo: the rule deleted last is back, in its place in the list. */
async function undoDelete(
	ctx: GuildCtx,
	state: State,
	rule: AutodeleteRule,
): Promise<Update<State, Msg>> {
	const restored = await restoreRule(ctx.guild.id, rule);
	const next = await backToList(ctx.guild.id, state);
	if (typeof restored === "object")
		return {
			state: { ...next, deleted: rule },
			response: warning(ctx.t.autodelete.ruleLimit(restored.limit)),
		};
	return { state: next };
}

export const autodeletePanel = element<State, Msg, InServer>({
	kind: "AUTODELETE",
	home: async (ctx) => ({ rules: await loadRules(ctx.guild.id), page: 0 }),
	// a stored state that doesn't fit redraws the panel from home
	state: STATE,
	openedBy: { slash: "autodelete" },
	requires: { guild: true, runner: ["manage_server", "manage_messages"] },
	encode(msg) {
		switch (msg.t) {
			case "filter":
				return [TAG.filter];
			case "page":
				return [TAG.page, String(msg.to)];
			case "edit":
			case "delete":
			case "toggle":
				return [TAG[msg.t], String(msg.id)];
			case "set":
				return [TAG.set, msg.part];
			default:
				return [TAG[msg.t]];
		}
	},
	decode([tag, a, ...rest]) {
		switch (tag) {
			// the channel menu's value is read from ctx.input
			case TAG.filter:
				return { t: "filter" };
			// a select's choices come after its parts
			case TAG.set: {
				const p = PARTS.find((x) => x === a);
				return p ? { t: "set", part: p, values: rest } : undefined;
			}
			case TAG.page: {
				const n = indexOf(a);
				return n === undefined ? undefined : { t: "page", to: n };
			}
			default: {
				const withId = WITH_ID.find((k) => TAG[k] === tag);
				if (withId) {
					const n = indexOf(a);
					return n === undefined ? undefined : { t: withId, id: n };
				}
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
				return { response: await openSettings(ctx) };
			case "filter":
				return {
					state: await reloaded(guildId, state, {
						filter: ctx.input?.channels()[0],
						page: 0,
					}),
				};
			case "page":
				return {
					state: await reloaded(guildId, state, { page: msg.to }),
				};
			case "new":
				return {
					state: await reloaded(guildId, state, { draft: blank() }),
				};
			case "cancel":
				return { state: await backToList(guildId, state) };
			case "edit":
				return await editRule(ctx, state, msg.id);
			case "delete": {
				const removed = await removeRule(guildId, msg.id);
				return {
					state: await backToList(
						guildId,
						state,
						removed ? { deleted: removed } : {},
					),
				};
			}
			case "undo":
				return state.deleted
					? await undoDelete(ctx, state, state.deleted)
					: {};
			case "toggle":
				return d?.id === msg.id
					? await toggleRule(ctx, state, d, msg.id)
					: {};
			case "set":
				return d ? setPart(ctx, state, d, msg.part, msg.values) : {};
			case "prefixes":
				return d ? setPrefixes(ctx, state, d) : {};
			case "custom":
				return d ? setCustomTime(ctx, state, d) : {};
			case "publish":
				return {
					state: await backToList(guildId, state, { publish: true }),
				};
			case "publishIn":
				return state.publish ? await setPublished(ctx, state) : {};
			case "save":
				return d && !everything(d)
					? await saveDraft(ctx, state, d)
					: {};
		}
	},
});

export const autodeleteCommand: Command = command({
	name: "autodelete",
	docs: {
		// the guide is /help/autodelete
		path: "/help/autodelete/panel",
		description: (t) => t.autodelete.command.description,
		slashDescription: (t) => t.autodelete.command.slashDescription,
		examples: [],
	},
	args: {},
	requires: { guild: true, runner: ["manage_server", "manage_messages"] },
	run: openPanel,
});

/** `autodelete list`, from before the panel: opens it, as `autodelete` does. */
export const autodeleteListCommand = command({
	name: "autodelete list",
	slash: false,
	docs: {
		description: (t) => t.autodelete.command.listDescription,
		examples: [],
		hidden: true,
	},
	args: {},
	requires: { guild: true, runner: ["manage_server", "manage_messages"] },
	run: openPanel,
});

/** The panel, private, on its first page. */
async function openPanel(ctx: GuildCtx): Promise<Response> {
	return autodeletePanel.create(
		ctx,
		{ rules: await loadRules(ctx.guild.id), page: 0 },
		{ visibility: "private" },
	);
}

/** /settings: the autodelete page, in place of the pressed message. */
async function autodeletePage(ctx: GuildCtx): Promise<Response> {
	return autodeletePanel.swapIn(ctx, {
		rules: await loadRules(ctx.guild.id),
		page: 0,
	});
}

async function autodeleteSummary(ctx: GuildCtx): Promise<Plain> {
	return rulesSummary(ctx, await loadRules(ctx.guild.id));
}

/**
 * How many rules, how many are paused somewhere (pause.ts), and how many others can't
 * work (their cards are orange).
 */
function rulesSummary(ctx: GuildCtx, rules: AutodeleteRule[]): Plain {
	const words = ctx.t.autodelete.area;
	const deletes = rules.filter((r) => r.type !== "publish").length;
	const published = publishes(rules).length;
	if (!deletes && !published) return words.none;
	const paused = rules.filter(
		(r) => r.type === "delete" && !r.disabled && r.pausedIn.length,
	);
	const failing = rules.filter(
		(r) => !paused.includes(r) && ruleProblem(ctx, r),
	).length;
	return words.joined([
		...(deletes ? [words.rules(deletes)] : []),
		...(published ? [words.publishing(published)] : []),
		...(paused.length ? [words.paused(paused.length)] : []),
		...(failing ? [words.failing(failing)] : []),
	]);
}

/** Its part of /settings. */
export const autodeleteArea: SettingsArea = {
	id: "autodelete",
	tag: "d",
	icon: "🗑️",
	name: (t) => t.autodelete.area.name,
	order: 40,
	open: autodeletePage,
	summary: autodeleteSummary,
	requires: { guild: true, runner: ["manage_messages"] },
};
