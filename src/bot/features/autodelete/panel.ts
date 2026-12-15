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
// the rule reads as a sentence. Rules the page can't show (publishing, inert, or only for
// some roles' members) open a page that can only delete them.

import { hasPermissions } from "../../../lib/permissions";
import { backToSettings } from "../settings/back";
import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import type { AutodeleteRule } from "./storage";
import { botCanDeleteIn } from "./apply-rules";
import { durationFormat } from "../../../lib/duration-format";
import {
	inlineCode,
	mentionList,
	messagesText,
	ruleSentence,
	whoText,
} from "./format-rule";
import { durationFromText } from "../../framework/duration";
import {
	button,
	channelSelect,
	command,
	container,
	element,
	labelled,
	layout,
	mentionableSelect,
	modal,
	raw,
	reply,
	roleSelect,
	row,
	section,
	select,
	textBlock,
	textInput,
	type Command,
	type Ctx,
	type GuildCtx,
	type Select,
	type Response,
	type InServer,
} from "../../framework";
import {
	DELETE_PARTS,
	RULE,
	addRule,
	loadRules,
	removeRule,
	replaceRule,
	ruleLimitText,
	saveRuleDisabled,
} from "./storage";
import { plural } from "../../../lib/text";
import {
	arrayOf,
	number,
	object,
	string,
	type Infer,
} from "../../../db/stored-json";

/** A delete rule being added (no id) or changed: the page's parts. */
/** A rule on the rule page: a delete rule's parts, and its id once it is stored. */
const DRAFT = object(DELETE_PARTS, { id: number });
type Draft = Infer<typeof DRAFT>;

/** As stored (the elements table): read through `readState`. */
const STATE = object(
	{
		/** the rules as last read (every press reads them again) */
		rules: arrayOf(RULE),
		page: number,
	},
	{
		/** only the rules that delete in this channel */
		filter: string,
		/** the rule page, when it's open */
		draft: DRAFT,
		/** a rule that can only be deleted here (publishing, inert, for some roles' members) */
		other: number,
	},
);
type State = Infer<typeof STATE>;

/** A stored state, checked; a TypeError for one that doesn't fit (the framework then redraws from home, or refuses the press). */
function readState(state: State): State {
	const problems: string[] = [];
	const checked = STATE(state, "autodelete panel", problems);
	if (!checked) throw new TypeError(problems.join("; "));
	return checked;
}

/** The page the panel shows: a rule being made or changed, a rule to delete, or the list. */
type Open =
	| { page: "draft"; draft: Draft }
	| { page: "other"; rule: AutodeleteRule }
	| { page: "list" };

function openPage(state: State): Open {
	if (state.draft) return { page: "draft", draft: state.draft };
	const rule = state.rules.find((r) => r.id === state.other);
	return rule ? { page: "other", rule } : { page: "list" };
}

type Part = "where" | "from" | "which" | "after" | "keep";

type Msg =
	| { t: "settings" }
	| { t: "filter"; channel?: string }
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
	| { t: "custom" };

const PAGE = 5;
const WARNING = 0xc46800;
const ON = 0x23a55a;
const OFF = 0x80848e;

const SECOND = 1000;
const TIMES = [
	5 * SECOND,
	10 * SECOND,
	30 * SECOND,
	60 * SECOND,
	5 * 60 * SECOND,
	15 * 60 * SECOND,
	60 * 60 * SECOND,
	6 * 60 * 60 * SECOND,
	24 * 60 * 60 * SECOND,
	7 * 24 * 60 * 60 * SECOND,
];
const CUSTOM = "custom";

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
	afterMs: 60 * SECOND,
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
function channelsOf(r: AutodeleteRule): string[] | undefined {
	if (r.type === "publish") return [r.channel];
	if (r.type === "inert") return [];
	return r.channels.length ? r.channels : undefined;
}

function deletesIn(ctx: Ctx, r: AutodeleteRule, channel: string): boolean {
	const where = channelsOf(r);
	if (!where) return true;
	const category = ctx.guilds.channel(channel)?.categoryId;
	return where.includes(channel) || (!!category && where.includes(category));
}

/** Why inter·punct can't delete where a rule deletes, or undefined. */
function cantDeleteWarning(
	ctx: GuildCtx,
	where: string[] | undefined,
	paused: string[] = [],
): string | undefined {
	const bot = ctx.guilds.botUserId ? `<@${ctx.guilds.botUserId}>` : "me";
	const cant = (where ?? []).filter((c) => !botCanDeleteIn(ctx.guilds, c));
	const all = [...cant, ...paused.filter((c) => !cant.includes(c))];
	if (all.length)
		return `⚠️ I can't delete messages in ${mentionList(all, "#")}: give ${bot} **Manage Messages** there`;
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

/** A rule's card: where and when, and which messages; with Edit on the list. */
function card(ctx: GuildCtx, r: AutodeleteRule, edit = true) {
	let head: string;
	let sub: string;
	if (r.type === "publish") {
		head = `📣 <#${r.channel}> · published automatically`;
		sub = "Every new announcement goes to the servers following it";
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
	const warning =
		disabled || r.type === "inert"
			? undefined
			: cantDeleteWarning(
					ctx,
					channelsOf(r),
					r.type === "delete" ? r.pausedIn : [],
				);
	const text = raw(`${disabled ? "⏸️ **Off** · " : ""}${head}\n-# ${sub}`);
	return container<Msg>({ accent: disabled ? OFF : warning ? WARNING : ON }, [
		edit
			? section<Msg>(
					[text],
					button({ label: "Edit", on: { t: "edit", id: r.id } }),
				)
			: textBlock(text),
		...(warning ? [textBlock(raw(warning))] : []),
	]);
}

// ---------------------------------------------------------------- the list

function shown(ctx: Ctx, state: State): AutodeleteRule[] {
	return state.filter
		? state.rules.filter((r) => deletesIn(ctx, r, state.filter!))
		: state.rules;
}

function renderList(state: State, ctx: GuildCtx) {
	const rules = shown(ctx, state);
	const pages = Math.max(1, Math.ceil(rules.length / PAGE));
	const page = Math.min(state.page, pages - 1);
	const n = state.rules.length;
	const summary = state.filter
		? `${rules.length} of ${n} rules delete in <#${state.filter}>`
		: n === 0
			? "No rules yet."
			: `${n} ${plural(n, "rule")}`;
	return layout<Msg>([
		row<Msg>(button({ label: "‹ All settings", on: { t: "settings" } })),
		textBlock(raw(`## 🧹 Autodelete\n-# ${summary}`)),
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
		...rules
			.slice(page * PAGE, page * PAGE + PAGE)
			.map((r) => card(ctx, r)),
		...(pages > 1
			? [
					row<Msg>(
						button({
							label: "‹ Previous",
							disabled: page === 0,
							on: { t: "page", to: page - 1 },
						}),
						button({
							label: `Page ${page + 1} of ${pages}`,
							disabled: true,
							on: { t: "page", to: page },
						}),
						button({
							label: "Next ›",
							disabled: page === pages - 1,
							on: { t: "page", to: page + 1 },
						}),
					),
				]
			: []),
		// below the rules: a new rule is added to the end of them
		row<Msg>(
			button({
				label: "Add a rule",
				emoji: "➕",
				style: "primary",
				on: { t: "new" },
			}),
		),
	]);
}

// ---------------------------------------------------------------- the rule page

/** One part of a rule: a heading, a hint, and its menu (all parts share one container). */
function part(title: string, hint: string, menu: Select<Msg>) {
	return [textBlock(raw(`**${title}**\n-# ${hint}`)), row<Msg>(menu)];
}

function renderDraft(d: Draft, ctx: GuildCtx) {
	const times = TIMES.includes(d.afterMs)
		? TIMES
		: [...TIMES, d.afterMs].sort((a, b) => a - b);
	const warning = everything(d)
		? "⚠️ This would delete every message in the server: choose channels, people or which messages."
		: cantDeleteWarning(ctx, d.channels.length ? d.channels : undefined);
	const prefixes =
		d.messages.type === "prefix" ? d.messages.prefixes : undefined;
	const id = d.id;
	return layout<Msg>([
		row<Msg>(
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
		),
		textBlock(raw(id === undefined ? "## New rule" : "## Change the rule")),
		container<Msg>({}, [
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
									`-# Starting with ${prefixes.map(inlineCode).join(" or ")}`,
								),
							],
							button({ label: "Change", on: { t: "prefixes" } }),
						),
					]
				: []),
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
						{
							label: "Custom…",
							description: "Type a time, like 90s or 2h 30m",
							value: CUSTOM,
						},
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
		]),
		container<Msg>({ accent: d.disabled ? OFF : warning ? WARNING : ON }, [
			textBlock(
				raw(
					d.disabled
						? `⏸️ **This rule is off.** When it's on, it ${ruleSentence(d).replace(/^Deletes/, "deletes")}`
						: ruleSentence(d),
				),
			),
			...(warning ? [textBlock(raw(warning))] : []),
		]),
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

function render(stored: State, ctx: GuildCtx) {
	const state = readState(stored);
	const open = openPage(state);
	switch (open.page) {
		case "draft":
			return renderDraft(open.draft, ctx);
		case "other":
			return renderOther(open.rule, ctx);
		case "list":
			return renderList(state, ctx);
	}
}

// ---------------------------------------------------------------- forms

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
					maxLength: 1000,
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

const warn = (text: string) =>
	reply(raw(text), { visibility: "private", tone: "warning" });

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
} as const;
const PARTS: Part[] = ["where", "from", "which", "after", "keep"];
const PLAIN = [
	"settings",
	"new",
	"cancel",
	"save",
	"prefixes",
	"custom",
] as const;

export const autodeletePanel = element<State, Msg, InServer>({
	kind: "AUTODELETE",
	home: async (ctx) => ({ rules: await loadRules(ctx.guild.id), page: 0 }),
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
			// a select's choices come after its parts
			case TAG.filter:
				return { t: "filter", ...(a ? { channel: a } : {}) };
			case TAG.set: {
				const p = PARTS.find((x) => x === a);
				return p ? { t: "set", part: p, values: rest } : undefined;
			}
			case TAG.page:
			case TAG.edit:
			case TAG.delete:
			case TAG.toggle: {
				const n = Number(a);
				if (!Number.isInteger(n) || n < 0) return undefined;
				if (tag === TAG.page) return { t: "page", to: n };
				return {
					t:
						tag === TAG.edit
							? "edit"
							: tag === TAG.delete
								? "delete"
								: "toggle",
					id: n,
				};
			}
			default: {
				const t = PLAIN.find((k) => TAG[k] === tag);
				return t ? { t } : undefined;
			}
		}
	},
	render,
	async update(stored, msg, ctx) {
		const state = readState(stored);
		const guildId = ctx.guild.id;
		const fresh = async (more: Partial<State> = {}): Promise<State> => ({
			...state,
			rules: await loadRules(guildId),
			...more,
		});
		const back = async (more: Partial<State> = {}) =>
			fresh({ draft: undefined, other: undefined, ...more });
		const d = state.draft;
		const withDraft = (next: Partial<Draft>) =>
			d ? { state: { ...state, draft: { ...d, ...next } } } : {};
		switch (msg.t) {
			case "settings":
				return { response: await backToSettings(ctx) };
			case "filter":
				return { state: await fresh({ filter: msg.channel, page: 0 }) };
			case "page":
				return { state: await fresh({ page: msg.to }) };
			case "new":
				return { state: await fresh({ draft: blank() }) };
			case "cancel":
				return { state: await back() };
			case "edit": {
				const rules = await loadRules(guildId);
				const r = rules.find((x) => x.id === msg.id);
				if (!r)
					return {
						state: await back(),
						response: warn("That rule was deleted already."),
					};
				const draft = draftOf(r);
				return {
					state: draft
						? { ...state, rules, draft }
						: { ...state, rules, other: r.id },
				};
			}
			case "delete":
				await removeRule(guildId, msg.id);
				return { state: await back() };
			case "toggle": {
				if (!d || d.id !== msg.id) return {};
				const off = !d.disabled;
				if (!(await saveRuleDisabled(guildId, msg.id, off)))
					return {
						state: await back(),
						response: warn("That rule was deleted already."),
					};
				// the page keeps its unsaved changes; only on or off was saved
				return {
					state: {
						...(await fresh()),
						draft: { ...d, disabled: off },
					},
				};
			}
			case "set": {
				if (!d) return {};
				const v = msg.values;
				switch (msg.part) {
					case "where":
						return withDraft({ channels: v });
					case "keep":
						return withDraft({ keepRoles: v });
					case "from": {
						// a mentionable menu's ids: roles, or else users
						const isRole = (id: string) =>
							!!ctx.input?.role(id) ||
							!!ctx.guilds.role(guildId, id);
						return withDraft({
							roles: v.filter(isRole),
							users: v.filter((id) => !isRole(id)),
						});
					}
					case "which":
						if (v[0] === "prefix")
							return d.messages.type === "prefix"
								? {}
								: { modal: prefixForm(d) };
						return withDraft({
							messages: {
								type: v[0] === "chat" ? "chat" : "all",
							},
						});
					case "after": {
						if (v[0] === CUSTOM) return { modal: customForm(d) };
						const ms = Number(v[0]);
						return Number.isFinite(ms) && ms > 0
							? withDraft({ afterMs: ms })
							: {};
					}
				}
				return {};
			}
			case "prefixes": {
				if (!d) return {};
				// the Change button opens the form; the form's answer comes back here
				if (!ctx.input?.fields.has("prefixes"))
					return { modal: prefixForm(d) };
				const prefixes = [
					...new Set(
						ctx.input
							.text("prefixes")
							.split("\n")
							.map((p) => p.trim())
							.filter((p) => p),
					),
				];
				return withDraft({
					messages: prefixes.length
						? { type: "prefix", prefixes }
						: { type: "all" },
				});
			}
			case "custom": {
				if (!d) return {};
				const text = ctx.input?.text("after") ?? "";
				const r = durationFromText(text);
				if ("error" in r || r.rest || r.ms < SECOND)
					return {
						response: warn(
							`I can't read ${inlineCode(text)} as a time of at least a second: try something like \`90s\`, \`2h 30m\` or \`3 days\`.`,
						),
					};
				return withDraft({ afterMs: r.ms });
			}
			case "save": {
				if (!d || everything(d)) return {};
				const { id, ...parts } = d;
				if (id === undefined) {
					const added = await addRule(guildId, ruleOf(parts));
					if ("limit" in added)
						return { response: warn(ruleLimitText(added.limit)) };
				} else if (
					!(await replaceRule(guildId, { ...ruleOf(parts), id }))
				)
					return {
						state: await back(),
						response: warn("That rule was deleted already."),
					};
				const next = await back();
				// a new rule is on the last page
				if (d.id === undefined)
					next.page = Math.max(
						0,
						Math.ceil(shown(ctx, next).length / PAGE) - 1,
					);
				return { state: next };
			}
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

/** The panel, private, on its first page. */
export async function openPanel(ctx: GuildCtx): Promise<Response> {
	return autodeletePanel.create(
		ctx,
		{ rules: await loadRules(ctx.guild.id), page: 0 },
		{ visibility: "private" },
	);
}

/** /settings: the autodelete page, in place of the pressed message. */
export async function autodeletePage(ctx: GuildCtx): Promise<Response> {
	return autodeletePanel.swapIn(ctx, {
		rules: await loadRules(ctx.guild.id),
		page: 0,
	});
}

export async function autodeleteSummary(ctx: GuildCtx): Promise<string> {
	const n = (await loadRules(ctx.guild.id)).length;
	return n ? `${n} ${plural(n, "rule")}` : "No rules yet.";
}
