// `/autodelete` (or `ip!autodelete`): a private panel of the server's autodelete rules.
//
// Each rule is a card: where, after how long, which messages, and an Edit button; green
// when it works, orange with what's wrong when inter·punct can't delete there. A channel
// menu at the top shows only the rules that delete in one channel.
//
// "Add a rule" and Edit open the same page, one block per part of a delete rule: where
// (channels or categories, or every channel), from whom (users, bots or roles, or anyone),
// which messages (every one, chat without links or files, or starting with some text),
// after how long (a menu, or Custom… to type a time), and whose messages to keep. Below them
// the rule reads as a sentence. Rules the page can't show (inert, or only for some roles'
// members) open a page that can only delete them.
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
	ruleLimitText,
	saveRuleDisabled,
} from "./storage";
import { botCanDeleteIn, publishProblem } from "./apply-rules";
import { durationFormat } from "../../../lib/duration-format";
import {
	mentionList,
	messagesText,
	prefixList,
	ruleSentence,
	whoText,
} from "./format-rule";
import {
	elementPageButtons,
	pageOf,
	inlineCode,
	areaHeader,
	type SettingsArea,
	ACCENT,
	button,
	channelSelect,
	command,
	type Command,
	container,
	type Ctx,
	element,
	type GuildCtx,
	type InServer,
	labelled,
	layout,
	mentionableSelect,
	modal,
	raw,
	type Response,
	roleSelect,
	row,
	section,
	select,
	type Select,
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
import { plural } from "../../../lib/text";
import type { ChannelId } from "../../../lib/snowflake";
import {
	absent,
	arrayOf,
	literal,
	number,
	object,
	oneOf,
	snowflake,
	type Check,
	type Infer,
} from "../../../db/stored-json";
import { DAY, HOUR, MINUTE, SECOND, WEEK } from "../../../lib/time-units";

/** A rule on the rule page: a delete rule's parts, and its id once it is stored. */
const DRAFT = object(DELETE_PARTS, { id: number });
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

type Part = "where" | "from" | "which" | "after" | "keep";

type Msg =
	| { t: "settings" }
	| { t: "filter" }
	| { t: "page"; to: number }
	| { t: "new" }
	| { t: "edit"; id: number }
	| { t: "cancel" }
	| { t: "save" }
	| { t: "delete"; id: number }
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
const ruleOf = (d: Draft) => ({ ...d, type: "delete" as const, pausedIn: [] });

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
): string | undefined {
	const bot = ctx.guilds.botUserId ? `<@${ctx.guilds.botUserId}>` : "me";
	const cantNow = (c: ChannelId) => !botCanDeleteIn(ctx.guilds, c);
	const lines: string[] = [];
	const cant = (where ?? []).filter((c) => cantNow(c) && !paused.includes(c));
	if (cant.length)
		lines.push(
			`⚠️ I can't delete messages in ${mentionList(cant, "#")}: give ${bot} **Manage Messages** there`,
		);
	const stuck = paused.filter(cantNow);
	if (stuck.length)
		lines.push(
			`⏸️ Paused in ${mentionList(stuck, "#")}: I couldn't delete messages there, so I stopped trying. Give ${bot} **Manage Messages** there, and the rule starts again with the next message`,
		);
	const back = paused.filter((c) => !cantNow(c));
	if (back.length)
		lines.push(
			`⏸️ Paused in ${mentionList(back, "#")}, where I couldn't delete messages. I can now: the rule starts again with the next message there`,
		);
	if (lines.length) return lines.join("\n");
	if (!where) {
		const g = ctx.guild.id;
		if (
			hasPermissions(
				ctx.guilds.botGuildPermissions(g),
				P.ManageMessages,
			) === false
		)
			return `⚠️ I can't delete messages in most channels: give ${bot} **Manage Messages**`;
	}
	return undefined;
}

/** Why inter·punct can't publish in a publish rule's channel, or undefined. */
function cantPublishWarning(ctx: GuildCtx, channel: ChannelId) {
	const problem = publishProblem(ctx.guilds, channel);
	const bot = ctx.guilds.botUserId ? `<@${ctx.guilds.botUserId}>` : "me";
	switch (problem) {
		case undefined:
			return undefined;
		case "gone":
			return "⚠️ That channel is gone: remove it from the list";
		case "type":
			return `⚠️ <#${channel}> isn't an announcement channel any more: messages there can't be published`;
		case "permission":
			return `⚠️ I can't publish others' messages in <#${channel}>: give ${bot} **Manage Messages** there`;
	}
}

/** What its card says can't work about a rule that's on, or undefined. */
function ruleProblem(ctx: GuildCtx, r: AutodeleteRule): string | undefined {
	if (r.type === "inert" || r.disabled) return undefined;
	return r.type === "publish"
		? cantPublishWarning(ctx, r.channel)
		: cantDeleteWarning(ctx, channelsOf(r), r.pausedIn);
}

/** A rule's card: where and when, and which messages; with Edit on the list. */
function card(ctx: GuildCtx, r: AutodeleteRule, edit = true) {
	let head: string;
	let sub: string;
	if (r.type === "publish") {
		head = `📣 <#${r.channel}> · published automatically`;
		sub = "Every new message goes to the servers following it";
	} else if (r.type === "inert") {
		head = "💤 Does nothing";
		sub = "A kind of rule inter·punct doesn't run: delete it";
	} else {
		const who = whoText(r);
		const which = messagesText(r.messages);
		head = `${r.channels.length ? mentionList(r.channels, "#") : "Every channel"} · after ${durationFormat(r.afterMs)}`;
		sub = r.onlyRoles.length
			? "Only some roles' messages"
			: which.charAt(0).toUpperCase() +
				which.slice(1) +
				(who ? ` from ${who}` : "") +
				(r.keepRoles.length
					? `, except from ${mentionList(r.keepRoles, "@&")}`
					: "");
	}
	const disabled = r.type !== "inert" && r.disabled;
	const problem = ruleProblem(ctx, r);
	const text = raw(`${disabled ? "⏸️ **Off** · " : ""}${head}\n-# ${sub}`);
	return container<Msg>(
		{
			accent: disabled
				? ACCENT.off
				: problem
					? ACCENT.warning
					: ACCENT.on,
		},
		[
			edit
				? section<Msg>(
						[text],
						button({ label: "Edit", on: { t: "edit", id: r.id } }),
					)
				: textBlock(text),
			...(problem ? [textBlock(raw(problem))] : []),
		],
	);
}

// ---------------------------------------------------------------- the list

function shown(ctx: Ctx, state: State): AutodeleteRule[] {
	return state.filter
		? state.rules.filter((r) => deletesIn(ctx, r, state.filter!))
		: state.rules;
}

function renderList(state: State, ctx: GuildCtx) {
	const rules = shown(ctx, state);
	// the state counts pages from 0
	const { items, page, pages } = pageOf(rules, state.page + 1, PAGE);
	const n = state.rules.length;
	const summary = state.filter
		? `${rules.length} of ${n} rules delete in <#${state.filter}>`
		: rulesSummary(ctx, state.rules);
	return layout<Msg>([
		...areaHeader<Msg>(ctx.t, autodeleteArea, { t: "settings" }, summary),
		...(n >= 3 || state.filter
			? [
					row<Msg>(
						channelSelect<Msg>({
							placeholder: "Show the rules for one channel",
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
		...items.map((r) => card(ctx, r)),
		...elementPageButtons<Msg>(page, pages, (to) => ({
			t: "page",
			to: to - 1,
		})),
		// below the rules: a new rule is added to the end of them
		row<Msg>(
			button({
				label: "Add a rule",
				emoji: "➕",
				style: "primary",
				on: { t: "new" },
			}),
			...(publishes(state.rules).length ||
			ctx.guilds
				.guildChannels(ctx.guild.id)
				.some((c) => c.type === ChannelType.GuildAnnouncement)
				? [
						button<Msg>({
							label: "Publish announcements",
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
	return layout<Msg>([
		row<Msg>(button({ label: "‹ Back", on: { t: "cancel" } })),
		textBlock(
			raw(
				"## 📣 Publish announcements\n-# Every new message in these announcement channels is published to the servers that follow them, the moment it's sent. Messages someone published already are skipped.",
			),
		),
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
					raw(
						channels.length
							? `Published: ${mentionList(channels, "#")}`
							: "Nothing is published automatically: choose channels below.",
					),
				),
				row<Msg>(
					channelSelect<Msg>({
						placeholder: "Choose announcement channels",
						min: 0,
						max: MAX_PUBLISHED,
						defaults: channels.slice(0, MAX_PUBLISHED),
						channelTypes: [ChannelType.GuildAnnouncement],
						on: { t: "publishIn" },
					}),
				),
				...problems.map((p) => textBlock(raw(p))),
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
		: { state: next, response: warning(ruleLimitText(limit)) };
}

// ---------------------------------------------------------------- the rule page

/** One part of a rule: a heading, a hint, and its menu (all parts share one container). */
function part(title: string, hint: string, menu: Select<Msg>) {
	return [textBlock(raw(`**${title}**\n-# ${hint}`)), row<Msg>(menu)];
}

/** Cancel; for a saved rule, also Turn this rule off (or on) and Delete this rule. */
function draftTopRow(d: Draft) {
	const id = d.id;
	return row<Msg>(
		button({ label: "‹ Cancel", on: { t: "cancel" } }),
		...(id === undefined
			? []
			: [
					// saved at once, unlike the rest of the page: turning a rule off is quick
					button<Msg>({
						label: d.disabled
							? "Turn this rule on"
							: "Turn this rule off",
						emoji: d.disabled ? "▶️" : "⏸️",
						on: { t: "toggle", id },
					}),
					button<Msg>({
						label: "Delete this rule",
						style: "danger",
						on: { t: "delete", id },
					}),
				]),
	);
}

/** Where the rule deletes, and whose messages. */
function whereAndFromParts(d: Draft) {
	return [
		...part(
			"Delete messages in",
			"Channels or categories. None chosen: every channel.",
			channelSelect<Msg>({
				placeholder: "Every channel",
				min: 0,
				max: 25,
				defaults: d.channels,
				channelTypes: WHERE_TYPES,
				on: { t: "set", part: "where", values: [] },
			}),
		),
		...part(
			"From",
			"Users, bots or roles. None chosen: anyone.",
			mentionableSelect<Msg>({
				placeholder: "Anyone",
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

/** Which messages: every one, chat only, or those starting with text (and Change). */
function whichMessagesPart(d: Draft) {
	const prefixes =
		d.messages.type === "prefix" ? d.messages.prefixes : undefined;
	return [
		textBlock(raw("**Which messages**")),
		row<Msg>(
			select<Msg>({
				placeholder: "Which messages",
				options: [
					{
						label: "Every message",
						value: "all",
						default: d.messages.type === "all",
					},
					{
						label: "Chat only",
						description:
							"Keeps messages with a link, a file or an embed: for media channels",
						value: "chat",
						default: d.messages.type === "chat",
					},
					{
						label: "Messages that start with some text…",
						description: prefixes
							? prefixes.join(" · ").slice(0, 100)
							: "Like other bots' commands",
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
							raw(
								`-# Starting with ${prefixList(prefixes, MAX_PREFIXES)}`,
							),
						],
						button({ label: "Change", on: { t: "prefixes" } }),
					),
				]
			: []),
	];
}

/** After how long the rule deletes, and whose messages it keeps. */
function afterAndKeepParts(d: Draft) {
	const times = timesWith(TIMES, d.afterMs);
	return [
		...part(
			"Delete after",
			"How long a message stays.",
			select<Msg>({
				placeholder: "Delete after",
				options: [
					...times.map((t) => ({
						label: durationFormat(t),
						value: String(t),
						default: t === d.afterMs,
					})),
					customTimeOption("90s or 2h 30m"),
				],
				on: { t: "set", part: "after", values: [] },
			}),
		),
		...part(
			"Keep the messages of",
			"Members with these roles, like your moderators. None chosen: no one's are kept.",
			roleSelect<Msg>({
				placeholder: "No one",
				min: 0,
				max: 25,
				defaults: d.keepRoles,
				on: { t: "set", part: "keep", values: [] },
			}),
		),
	];
}

/** The rule as a sentence, and what can't work about it. */
function draftSummary(d: Draft, problem: string | undefined) {
	return container<Msg>(
		{
			accent: d.disabled
				? ACCENT.off
				: problem
					? ACCENT.warning
					: ACCENT.on,
		},
		[
			textBlock(
				raw(
					d.disabled
						? `⏸️ **This rule is off.** When it's on, it ${ruleSentence(d).replace(/^Deletes/, "deletes")}`
						: ruleSentence(d),
				),
			),
			...(problem ? [textBlock(raw(problem))] : []),
		],
	);
}

function renderDraft(d: Draft, ctx: GuildCtx) {
	const problem = everything(d)
		? "⚠️ This would delete every message in the server: choose channels, people or which messages."
		: cantDeleteWarning(ctx, d.channels.length ? d.channels : undefined);
	const id = d.id;
	return layout<Msg>([
		draftTopRow(d),
		textBlock(raw(id === undefined ? "## New rule" : "## Change the rule")),
		container<Msg>({}, [
			...whereAndFromParts(d),
			...whichMessagesPart(d),
			...afterAndKeepParts(d),
		]),
		draftSummary(d, problem),
		row<Msg>(
			button({
				label: id === undefined ? "Add the rule" : "Save changes",
				style: "success",
				disabled: everything(d),
				on: { t: "save" },
			}),
		),
	]);
}

/** A rule the page can't show: only Delete changes it. */
function renderOther(r: AutodeleteRule, ctx: GuildCtx) {
	return layout<Msg>([
		row<Msg>(
			button({ label: "‹ Back", on: { t: "cancel" } }),
			button<Msg>({
				label: "Delete this rule",
				style: "danger",
				on: { t: "delete", id: r.id },
			}),
		),
		card(ctx, r, false),
		textBlock(raw("-# This kind of rule can only be deleted here.")),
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

function prefixForm(d: Draft) {
	return modal<Msg>({
		title: "Messages starting with…",
		keepDraft: false,
		items: [
			labelled({
				label: "Starting with",
				description: "One per line. Upper and lower case must match.",
				key: "prefixes",
				input: textInput({
					style: "paragraph",
					placeholder: "!rank\nhttps://tenor.com/",
					maxLength: PREFIX_FORM_LENGTH,
					...(d.messages.type === "prefix"
						? { value: d.messages.prefixes.join("\n") }
						: {}),
				}),
			}),
		],
		on: { t: "prefixes" },
	});
}

function customForm(d: Draft) {
	return modal<Msg>({
		title: "Delete after",
		keepDraft: false,
		items: [
			labelled({
				label: "Delete after",
				description: "Like 90s, 2h 30m or 3 days.",
				key: "after",
				input: textInput({
					value: durationFormat(d.afterMs),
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
} as const;
const PARTS: Part[] = ["where", "from", "which", "after", "keep"];
const PLAIN = [
	"settings",
	"new",
	"cancel",
	"save",
	"prefixes",
	"custom",
	"publish",
	"publishIn",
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
	return { ...state, rules: await loadRules(guildId), ...more };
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
	guildId: string,
	state: State,
): Promise<Update<State, Msg>> {
	return {
		state: await backToList(guildId, state),
		response: deletedAlready("rule"),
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
	if (!r) return await ruleGone(ctx.guild.id, state);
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
		return await ruleGone(guildId, state);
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
					: { modal: prefixForm(d) };
			return withDraft(state, d, {
				messages: { type: v[0] === "chat" ? "chat" : "all" },
			});
		case "after": {
			if (v[0] === CUSTOM_TIME) return { modal: customForm(d) };
			const ms = pickedTime(v[0]);
			return ms ? withDraft(state, d, { afterMs: ms }) : {};
		}
	}
	return {};
}

/** The prefixes form: opens it, then sets the texts typed (none: every message). */
function setPrefixes(
	ctx: GuildCtx,
	state: State,
	d: Draft,
): Update<State, Msg> {
	// the Change button opens the form; the form's answer comes back here
	if (!ctx.input?.fields.has("prefixes")) {
		// a rule stored before the form's limits can hold more than the form shows
		if (
			d.messages.type === "prefix" &&
			(d.messages.prefixes.length > MAX_PREFIXES ||
				d.messages.prefixes.join("\n").length > PREFIX_FORM_LENGTH)
		)
			return {
				response: warning(
					`This rule has ${d.messages.prefixes.length} texts to start with, more than the form holds. To change them, add a new rule and delete this one.`,
				),
			};
		return { modal: prefixForm(d) };
	}
	const prefixes = [
		...new Set(
			ctx.input
				.text("prefixes")
				.split("\n")
				.map((p) => p.trim())
				.filter((p) => p),
		),
	];
	if (prefixes.length > MAX_PREFIXES)
		return {
			response: warning(
				`A rule can have at most ${MAX_PREFIXES} texts to start with, and you typed ${prefixes.length}: put the others in another rule.`,
			),
		};
	return withDraft(state, d, {
		messages: prefixes.length
			? { type: "prefix", prefixes }
			: { type: "all" },
	});
}

/** The Custom… form's answer: a time of at least a second and at most MAX_AFTER_MS. */
function setCustomTime(
	ctx: GuildCtx,
	state: State,
	d: Draft,
): Update<State, Msg> {
	const text = ctx.input?.text("after") ?? "";
	const ms = customTime(text);
	if (ms === undefined)
		return {
			response: warning(
				`I can't read ${inlineCode(text)} as a time of at least a second: try something like \`90s\`, \`2h 30m\` or \`3 days\`.`,
			),
		};
	if (ms > MAX_AFTER_MS)
		return {
			response: warning(
				"A rule can wait at most a year: try a shorter time.",
			),
		};
	return withDraft(state, d, { afterMs: ms });
}

/** Adds the draft as a new rule (shown on the last page) or replaces the rule it changes. */
async function saveDraft(
	ctx: GuildCtx,
	state: State,
	d: Draft,
): Promise<Update<State, Msg>> {
	const guildId = ctx.guild.id;
	const { id, ...parts } = d;
	if (id === undefined) {
		const added = await addRule(guildId, ruleOf(parts));
		if ("limit" in added)
			return { response: warning(ruleLimitText(added.limit)) };
	} else if (!(await replaceRule(guildId, { ...ruleOf(parts), id })))
		return await ruleGone(guildId, state);
	const next = await backToList(guildId, state);
	// a new rule is on the last page
	if (d.id === undefined)
		next.page = Math.max(0, Math.ceil(shown(ctx, next).length / PAGE) - 1);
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
			case "delete":
				await removeRule(guildId, msg.id);
				return { state: await backToList(guildId, state) };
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
		description:
			"Set up the rules that delete messages a set time after they're sent: a panel of the rules, to add, change, delete and filter them.",
		slashDescription:
			"Set up rules that delete messages a set time after they're sent.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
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
		description:
			"Opens the autodelete panel, as {Command|autodelete} does.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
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

async function autodeleteSummary(ctx: GuildCtx): Promise<string> {
	return rulesSummary(ctx, await loadRules(ctx.guild.id));
}

/**
 * How many rules, how many are paused somewhere (pause.ts), and how many others can't
 * work (their cards are orange).
 */
function rulesSummary(ctx: GuildCtx, rules: AutodeleteRule[]): string {
	const n = rules.length;
	if (!n) return "No rules yet.";
	const paused = rules.filter(
		(r) => r.type === "delete" && !r.disabled && r.pausedIn.length,
	);
	const failing = rules.filter(
		(r) => !paused.includes(r) && ruleProblem(ctx, r),
	).length;
	return [
		`${n} ${plural(n, "rule")}`,
		...(paused.length ? [`⏸️ ${paused.length} paused`] : []),
		...(failing
			? [`⚠️ ${failing} ${failing === 1 ? "needs" : "need"} fixing`]
			: []),
	].join(" · ");
}

/** Its part of /settings. */
export const autodeleteArea: SettingsArea = {
	id: "autodelete",
	tag: "d",
	icon: "🗑️",
	name: "Autodelete",
	about: "Delete messages a set time after they're sent.",
	order: 40,
	open: autodeletePage,
	summary: autodeleteSummary,
	requires: { guild: true, runner: ["manage_messages"] },
};
