// `ip!autodelete` and
// `/autodelete` open a private panel of the server's autodelete rules, instead of seven
// commands (an `add` per kind of rule, `list`, `remove` by number).
//
// Each rule is a card: where, after how long, which messages, and an Edit button; green
// when it works, orange with what's wrong when inter·punct can't delete there. A channel
// menu at the top shows only the rules that delete in one channel.
//
// A rule is made of parts rather than picked from a list of kinds: "Add a rule" and Edit
// open the same page, one block per part: where (channels or categories, or every
// channel), from whom (users, bots or roles, or anyone), which messages (every one, chat
// without links or files, or starting with some text), after how long (a menu, or Custom…
// to type a time), and whose messages to keep. Below them the rule reads as a sentence.
// Rules made by the old commands open on the same page; saving one makes it a rule of
// parts (`match`). Autopublish and counting rules can only be deleted here.

import { backToSettings } from "../settings/back";
import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import type {
	AutodeleteRule,
	AutodeleteRuleNoId,
	MatchMessages,
} from "./storage";
import { durationFormat } from "../../../lib/duration-format";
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
	type Update,
} from "../../framework";
import {
	addRules,
	listRules,
	removeRule,
	replaceRule,
	setRuleDisabled,
} from "./storage";

/** A rule being added or changed: the page's parts. */
type Draft = {
	/** the rule it changes; none: a new rule */
	id?: number;
	channels: string[];
	users: string[];
	roles: string[];
	messages: MatchMessages;
	after: number;
	keep: string[];
	/** the rule is turned off (it's kept, and deletes nothing) */
	disabled?: boolean;
};

type State = {
	/** the rules as last read (every press reads them again) */
	rules: AutodeleteRule[];
	/** only the rules that delete in this channel */
	filter?: string;
	page: number;
	/** the rule page, when it's open */
	draft?: Draft;
	/** a rule that can only be deleted here (autopublish, counting) */
	other?: number;
};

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

const S = 1000;
const TIMES = [
	5 * S,
	10 * S,
	30 * S,
	60 * S,
	5 * 60 * S,
	15 * 60 * S,
	60 * 60 * S,
	6 * 60 * 60 * S,
	24 * 60 * 60 * S,
	7 * 24 * 60 * 60 * S,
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
	after: 60 * S,
	keep: [],
});

/** A rule as the page's parts; undefined for one the page can't show (autopublish,
 * counting, or one that only applies to some roles' members). */
function draftOf(r: AutodeleteRule): Draft | undefined {
	if (typeof r.duration !== "number") return undefined;
	if (r.apply_roles?.include_only.length) return undefined;
	const base = {
		...blank(),
		id: r.id,
		after: r.duration,
		keep: r.apply_roles?.exclude ?? [],
		...(r.disabled ? { disabled: true } : {}),
	};
	const only = r.only_channels ?? [];
	switch (r.type) {
		case "channel":
			return { ...base, channels: [r.channel] };
		case "textonly":
			return {
				...base,
				channels: [r.channel],
				messages: { type: "textonly" },
			};
		case "user":
			return { ...base, channels: only, users: [r.user] };
		case "role":
			return { ...base, channels: only, roles: [r.role] };
		case "prefix":
			return {
				...base,
				channels: only,
				messages: { type: "prefix", prefixes: [r.prefix] },
			};
		case "match":
			return {
				...base,
				channels: r.channels,
				users: r.users,
				roles: r.roles,
				messages: r.messages,
			};
		case "counting":
			return undefined;
	}
}

function ruleOf(d: Draft): AutodeleteRuleNoId {
	return {
		type: "match",
		channels: d.channels,
		users: d.users,
		roles: d.roles,
		messages: d.messages,
		duration: d.after,
		...(d.keep.length
			? { apply_roles: { exclude: d.keep, include_only: [] } }
			: {}),
		...(d.disabled ? { disabled: true } : {}),
		...(d.id === undefined ? {} : { id: d.id }),
	};
}

const list = (ids: string[], prefix: string) =>
	ids.map((id) => `<${prefix}${id}>`).join(", ");
const code = (s: string) => `\`${s.replace(/`/g, "ˋ")}\``;

const whoText = (d: Draft) =>
	[list(d.users, "@"), list(d.roles, "@&")].filter((x) => x).join(", ");
function whichText(m: MatchMessages): string {
	switch (m.type) {
		case "all":
			return "every message";
		case "textonly":
			return "chat (messages without a link, a file or an embed)";
		case "prefix":
			return `messages starting with ${m.prefixes.map(code).join(" or ")}`;
	}
}

/** The rule as a sentence. */
function sentence(d: Draft): string {
	const who = whoText(d);
	const where = d.channels.length
		? `in ${list(d.channels, "#")}`
		: "in every channel";
	const keep = d.keep.length ? `, except from ${list(d.keep, "@&")}` : "";
	return `Deletes ${whichText(d.messages)}${who ? ` from ${who}` : ""} ${where} after ${durationFormat(d.after)}${keep}.`;
}

/** A rule that would delete everything everyone says everywhere. */
const everything = (d: Draft) =>
	!d.channels.length &&
	!d.users.length &&
	!d.roles.length &&
	d.messages.type === "all";

/** The channels a rule deletes in (categories as chosen); undefined: every channel. */
function channelsOf(r: AutodeleteRule): string[] | undefined {
	if (r.type === "channel" || r.type === "textonly" || r.type === "counting")
		return [r.channel];
	if (r.type === "match") return r.channels.length ? r.channels : undefined;
	return r.only_channels?.length ? r.only_channels : undefined;
}

function deletesIn(ctx: Ctx, r: AutodeleteRule, channel: string): boolean {
	const where = channelsOf(r);
	if (!where) return true;
	const category = ctx.guilds.channel(channel)?.categoryId;
	return where.includes(channel) || (!!category && where.includes(category));
}

/** Why inter·punct can't delete where a rule deletes, or undefined. */
function problem(
	ctx: GuildCtx,
	where: string[] | undefined,
	paused: string[] = [],
): string | undefined {
	const bot = ctx.guilds.botUserId ? `<@${ctx.guilds.botUserId}>` : "me";
	const need = P.ManageMessages | P.ViewChannel;
	const cant = (where ?? []).filter((c) => {
		const perms = ctx.guilds.botPermissionsFor(c);
		return perms !== undefined && (perms & need) !== need;
	});
	const all = [...cant, ...paused.filter((c) => !cant.includes(c))];
	if (all.length)
		return `⚠️ I can't delete messages in ${list(all, "#")}: give ${bot} **Manage Messages** there`;
	if (!where) {
		const g = ctx.guild.id;
		const roles = ctx.guilds.botRoles(g);
		const perms =
			roles && ctx.guilds.botUserId
				? ctx.guilds.guildPermissions(g, ctx.guilds.botUserId, roles)
				: undefined;
		if (perms !== undefined && (perms & P.ManageMessages) === 0n)
			return `⚠️ I can't delete messages in most channels: give ${bot} **Manage Messages**`;
	}
	return undefined;
}

/** A rule's card: where and when, which messages, and Edit. */
function card(ctx: GuildCtx, r: AutodeleteRule) {
	const d = draftOf(r);
	let head: string;
	let sub: string;
	if (d) {
		const who = whoText(d);
		const which = whichText(d.messages);
		head = `${d.channels.length ? list(d.channels, "#") : "Every channel"} · after ${durationFormat(d.after)}`;
		sub =
			which.charAt(0).toUpperCase() +
			which.slice(1) +
			(who ? ` from ${who}` : "") +
			(d.keep.length ? `, except from ${list(d.keep, "@&")}` : "");
	} else if (typeof r.duration !== "number") {
		head = `📣 ${list(channelsOf(r) ?? [], "#")} · published automatically`;
		sub = "Every new announcement goes to the servers following it";
	} else if (r.type === "counting") {
		head = `🔢 <#${r.channel}> · after ${durationFormat(r.duration)}`;
		sub = "Messages that don't count";
	} else {
		const where = channelsOf(r);
		head = `${where ? list(where, "#") : "Every channel"} · after ${durationFormat(r.duration)}`;
		sub = "Only some roles' messages";
	}
	const warning = r.disabled
		? undefined
		: problem(ctx, channelsOf(r), r.paused_channels);
	return container<Msg>(
		{ accent: r.disabled ? OFF : warning ? WARNING : ON },
		[
			section<Msg>(
				[raw(`${r.disabled ? "⏸️ **Off** · " : ""}${head}\n-# ${sub}`)],
				button({ label: "Edit", on: { t: "edit", id: r.id } }),
			),
			...(warning ? [textBlock(raw(warning))] : []),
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
	const pages = Math.max(1, Math.ceil(rules.length / PAGE));
	const page = Math.min(state.page, pages - 1);
	const n = state.rules.length;
	const summary = state.filter
		? `${rules.length} of ${n} rules delete in <#${state.filter}>`
		: n === 0
			? "No rules yet."
			: `${n} ${n === 1 ? "rule" : "rules"}`;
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
	const times = TIMES.includes(d.after)
		? TIMES
		: [...TIMES, d.after].sort((a, b) => a - b);
	const warning = everything(d)
		? "⚠️ This would delete every message in the server: choose channels, people or which messages."
		: problem(ctx, d.channels.length ? d.channels : undefined);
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
							value: "textonly",
							default: d.messages.type === "textonly",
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
									`-# Starting with ${prefixes.map(code).join(" or ")}`,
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
							default: t === d.after,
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
					defaults: d.keep,
					on: { t: "set", part: "keep", values: [] },
				}),
			),
		]),
		container<Msg>({ accent: d.disabled ? OFF : warning ? WARNING : ON }, [
			textBlock(
				raw(
					`${d.disabled ? "⏸️ **This rule is off.** When it's on, it " : ""}${d.disabled ? sentence(d).replace(/^Deletes/, "deletes") : sentence(d)}`,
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

/** A rule only Delete can change (autopublish, counting). */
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
		card(ctx, r),
		textBlock(raw("-# This kind of rule can only be deleted here.")),
	]);
}

function render(state: State, ctx: GuildCtx) {
	if (state.draft) return renderDraft(state.draft, ctx);
	const other = state.rules.find((r) => r.id === state.other);
	if (other) return renderOther(other, ctx);
	return renderList(state, ctx);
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
					value: durationFormat(d.after),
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

/** The panel with the draft changed. */
const withDraft = (state: State, d: Draft, next: Partial<Draft>) => ({
	state: { ...state, draft: { ...d, ...next } },
});

/** Back to the list, its rules read again. */
async function relisted(ctx: GuildCtx, state: State): Promise<State> {
	return {
		...state,
		rules: await listRules(ctx.guild.id),
		draft: undefined,
		other: undefined,
	};
}

/** One of the draft's menus: where, from whom, which messages, after how long, what to keep. */
function setPart(
	ctx: GuildCtx,
	state: State,
	d: Draft,
	which: Part,
	v: string[],
): Update<State, Msg> {
	switch (which) {
		case "where":
			return withDraft(state, d, { channels: v });
		case "keep":
			return withDraft(state, d, { keep: v });
		case "from": {
			// a mentionable menu's ids: roles, or else users
			const isRole = (id: string) =>
				!!ctx.input?.role(id) || !!ctx.guilds.role(ctx.guild.id, id);
			return withDraft(state, d, {
				roles: v.filter(isRole),
				users: v.filter((id) => !isRole(id)),
			});
		}
		case "which":
			if (v[0] === "prefix")
				return d.messages.type === "prefix"
					? {}
					: { modal: prefixForm(d) };
			return withDraft(state, d, {
				messages: {
					type: v[0] === "textonly" ? "textonly" : "all",
				},
			});
		case "after": {
			if (v[0] === CUSTOM) return { modal: customForm(d) };
			const ms = Number(v[0]);
			return Number.isFinite(ms) && ms > 0
				? withDraft(state, d, { after: ms })
				: {};
		}
	}
	return {};
}

/** Saves the draft: adds the new rule (on the last page) or replaces the one it edits. */
async function saveDraft(
	ctx: GuildCtx,
	state: State,
	d: Draft,
): Promise<Update<State, Msg>> {
	if (d.id === undefined) {
		const { added, limit } = await addRules(ctx.guild.id, [ruleOf(d)]);
		if (!added)
			return {
				response: warn(
					`A server can have ${limit} rules: delete the ones you don't use, or ask on the support server: <https://interpunct.info/support>`,
				),
			};
	} else if (!(await replaceRule(ctx.guild.id, ruleOf(d) as AutodeleteRule)))
		return {
			state: await relisted(ctx, state),
			response: warn("That rule was deleted already."),
		};
	const next = await relisted(ctx, state);
	// a new rule is on the last page
	if (d.id === undefined)
		next.page = Math.max(0, Math.ceil(shown(ctx, next).length / PAGE) - 1);
	return { state: next };
}

export const autodeletePanel = element<State, Msg, InServer>({
	kind: "AUTODELETE",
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
	async update(state, msg, ctx) {
		const guildId = ctx.guild.id;
		const fresh = async (more: Partial<State> = {}): Promise<State> => ({
			...state,
			rules: await listRules(guildId),
			...more,
		});
		const back = async (more: Partial<State> = {}) =>
			fresh({ draft: undefined, other: undefined, ...more });
		const d = state.draft;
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
				const rules = await listRules(guildId);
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
				if (!(await setRuleDisabled(guildId, msg.id, off)))
					return {
						state: await back(),
						response: warn("That rule was deleted already."),
					};
				// the page keeps its unsaved changes; only on or off was saved
				return {
					state: {
						...(await fresh()),
						draft: { ...d, disabled: off || undefined },
					},
				};
			}
			case "set":
				return d ? setPart(ctx, state, d, msg.part, msg.values) : {};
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
				return withDraft(state, d, {
					messages: prefixes.length
						? { type: "prefix", prefixes }
						: { type: "all" },
				});
			}
			case "custom": {
				if (!d) return {};
				const text = ctx.input?.text("after") ?? "";
				const r = durationFromText(text);
				if ("error" in r || r.rest || r.ms < S)
					return {
						response: warn(
							`I can't read ${code(text)} as a time of at least a second: try something like \`90s\`, \`2h 30m\` or \`3 days\`.`,
						),
					};
				return withDraft(state, d, { after: r.ms });
			}
			case "save":
				return d && !everything(d)
					? await saveDraft(ctx, state, d)
					: {};
		}
	},
});

export const panelCommand: Command = command({
	name: "autodelete",
	docs: {
		// the guide is /help/autodelete
		path: "/help/autodelete/panel",
		usage: "autodelete",
		description:
			"Set up the rules that delete messages a set time after they're sent: a panel of the rules, to add, change, delete and filter them.",
		slashDescription:
			"Set up rules that delete messages a set time after they're sent.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
	},
	args: {},
	requires: { guild: true, runner: ["manage_server", "manage_messages"] },
	async run(ctx) {
		return autodeletePanel.create(
			ctx,
			{ rules: await listRules(ctx.guild.id), page: 0 },
			{ visibility: "private" },
		);
	},
});

/** /settings: the autodelete page, in place of the pressed message. */
export async function autodeletePage(ctx: GuildCtx): Promise<Response> {
	return autodeletePanel.swapIn(ctx, {
		rules: await listRules(ctx.guild.id),
		page: 0,
	});
}

export async function autodeleteSummary(ctx: GuildCtx): Promise<string> {
	const n = (await listRules(ctx.guild.id)).length;
	return n ? `${n} rule${n === 1 ? "" : "s"}` : "No rules yet.";
}
