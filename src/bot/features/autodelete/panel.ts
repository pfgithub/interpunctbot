// UX PROPOSAL (branch only, for the owner's review in the demo): `ip!autodelete` and
// `/autodelete` open a private panel of the server's autodelete rules, instead of seven
// commands (an `add` per kind of rule, `list`, `remove` by number).
//
// Each rule is a card: what it deletes, after how long, where, and an Edit button; green
// when it works, orange with what's wrong when inter·punct can't delete there. "Add a
// rule" is a menu of the kinds of rule, each opening a form that takes several channels,
// users, roles or prefixes at once (a rule each), the time from a menu (no typing a
// duration), and what the old commands couldn't do: keep some roles' messages, and limit
// a user, role or prefix rule to some channels. Edit changes a rule in place (its time,
// what it covers, where) or removes it. A channel menu at the top shows only the rules
// that delete in one channel. Autopublish rules show too, to be removed.

import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import type { AutodeleteRule, AutodeleteRuleNoID } from "../../../Database";
import { durationFormat } from "../../../lib/durationFormat";
import {
	button,
	channelSelect,
	checkbox,
	command,
	container,
	element,
	labelled,
	layout,
	modal,
	modalText,
	raw,
	reply,
	row,
	section,
	select,
	selectInput,
	textBlock,
	textInput,
	type Command,
	type Ctx,
} from "../../framework";
import { addRules, listRules, removeRule, replaceRule } from "./storage";

type Kind = "channel" | "textonly" | "user" | "role" | "prefix";
const KINDS: Kind[] = ["channel", "textonly", "user", "role", "prefix"];

type State = {
	/** the rules as last read (every press reads them again) */
	rules: AutodeleteRule[];
	/** only the rules that delete in this channel */
	filter?: string;
	page: number;
};

type Msg =
	| { t: "settings" }
	| { t: "filter"; channel?: string }
	| { t: "add"; kind?: Kind }
	| { t: "create"; kind: Kind }
	| { t: "edit" | "save"; id: number }
	| { t: "page"; to: number };

const PAGE = 5;
const WARNING = 0xc46800;
const ON = 0x23a55a;

/** The times on offer (ms): a menu, so there's nothing to mistype. */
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

const ADD_OPTIONS: Record<
	Kind,
	{ label: string; description: string; title: string }
> = {
	channel: {
		label: "Every message in a channel",
		description: "A channel that clears itself, like #bot-commands",
		title: "Delete every message in…",
	},
	textonly: {
		label: "Chat in a media channel",
		description: "Messages without a link or a file: the media stays",
		title: "Keep only media in…",
	},
	user: {
		label: "Messages from a user or bot",
		description: "Like another bot's level-up messages",
		title: "Delete the messages of…",
	},
	role: {
		label: "Messages from members with a role",
		description: "Every message of everyone with the role",
		title: "Delete the messages of a role",
	},
	prefix: {
		label: "Messages that start with some text",
		description: "Like other bots' commands",
		title: "Delete messages starting with…",
	},
};

// ---------------------------------------------------------------- what a rule is

const isAutodelete = (r: AutodeleteRule) => typeof r.duration === "number";

/** Where a rule deletes: its channel, its only_channels, or every channel (undefined). */
function channelsOf(r: AutodeleteRule): string[] | undefined {
	if (r.type === "channel" || r.type === "textonly" || r.type === "counting")
		return [r.channel];
	return r.only_channels?.length ? r.only_channels : undefined;
}

function deletesIn(r: AutodeleteRule, channel: string): boolean {
	const where = channelsOf(r);
	return where === undefined || where.includes(channel);
}

const mentions = (ids: string[], prefix: string) =>
	ids.map((id) => `<${prefix}${id}>`).join(", ");

/** Why inter·punct can't delete in a rule's channels, or undefined. */
function problem(ctx: Ctx, r: AutodeleteRule): string | undefined {
	const bot = ctx.guilds.botUserId ? `<@${ctx.guilds.botUserId}>` : "me";
	const need = P.ManageMessages | P.ViewChannel;
	const where = channelsOf(r);
	const cant = (where ?? []).filter((c) => {
		const perms = ctx.guilds.botPermissionsFor(c);
		return perms !== undefined && (perms & need) !== need;
	});
	const paused = (r.paused_channels ?? []).filter((c) => !cant.includes(c));
	const all = [...cant, ...paused];
	if (all.length)
		return `⚠️ I can't delete messages in ${mentions(all, "#")}: give ${bot} **Manage Messages** there`;
	if (!where) {
		const g = ctx.guild!.id;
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

/** A rule's card: what it deletes, when, where, and Edit. */
function card(ctx: Ctx, r: AutodeleteRule) {
	const when =
		typeof r.duration === "number"
			? `after ${durationFormat(r.duration)}`
			: "published automatically";
	const where = (x: AutodeleteRule) => {
		const only = channelsOf(x);
		return only ? `in ${mentions(only, "#")}` : "in every channel";
	};
	const kept = r.apply_roles?.exclude.length
		? `, except from ${mentions(r.apply_roles.exclude, "@&")}`
		: "";
	let head: string;
	let sub: string;
	switch (r.type) {
		case "channel":
			if (typeof r.duration !== "number") {
				head = `📣 <#${r.channel}> · ${when}`;
				sub =
					"Every new announcement is published to the servers following it";
			} else {
				head = `🗑️ <#${r.channel}> · ${when}`;
				sub = `Every message${kept}`;
			}
			break;
		case "textonly":
			head = `🖼️ <#${r.channel}> · ${when}`;
			sub = `Messages without a link or a file${kept}`;
			break;
		case "user":
			head = `👤 <@${r.user}> · ${when}`;
			sub = `Their messages ${where(r)}`;
			break;
		case "role":
			head = `🏷️ <@&${r.role}> · ${when}`;
			sub = `Their members' messages ${where(r)}${kept}`;
			break;
		case "prefix":
			head = `✂️ Starting with \`${r.prefix.replace(/`/g, "ˋ")}\` · ${when}`;
			sub = `Messages ${where(r)}${kept}`;
			break;
		case "counting":
			head = `🔢 <#${r.channel}> · ${when}`;
			sub = "Messages that don't count";
			break;
	}
	const warning = problem(ctx, r);
	return container<Msg>({ accent: warning ? WARNING : ON }, [
		section<Msg>(
			[raw(`${head}\n-# ${sub}`)],
			button({ label: "Edit", on: { t: "edit", id: r.id } }),
		),
		...(warning ? [textBlock(raw(warning))] : []),
	]);
}

// ---------------------------------------------------------------- the panel

function shown(state: State): AutodeleteRule[] {
	return state.filter
		? state.rules.filter((r) => deletesIn(r, state.filter!))
		: state.rules;
}

function render(state: State, ctx: Ctx) {
	const list = shown(state);
	const pages = Math.max(1, Math.ceil(list.length / PAGE));
	const page = Math.min(state.page, pages - 1);
	const deleting = state.rules.filter(isAutodelete).length;
	const summary = state.filter
		? `${list.length} of ${state.rules.length} rules delete in <#${state.filter}>`
		: state.rules.length === 0
			? "No rules yet: add one below."
			: `${deleting} ${deleting === 1 ? "rule deletes" : "rules delete"} messages a set time after they're sent${
					deleting < state.rules.length
						? `, ${state.rules.length - deleting} ${state.rules.length - deleting === 1 ? "publishes" : "publish"} announcements`
						: ""
				}`;
	return layout<Msg>([
		row<Msg>(button({ label: "‹ All settings", on: { t: "settings" } })),
		textBlock(raw(`## 🧹 Autodelete\n-# ${summary}`)),
		...(state.rules.length >= 3 || state.filter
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
		...list.slice(page * PAGE, page * PAGE + PAGE).map((r) => card(ctx, r)),
		row<Msg>(
			select<Msg>({
				placeholder: "➕ Add a rule…",
				options: KINDS.map((k) => ({
					label: ADD_OPTIONS[k].label,
					description: ADD_OPTIONS[k].description,
					value: k,
				})),
				on: { t: "add" },
			}),
		),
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
	]);
}

// ---------------------------------------------------------------- forms

function timeInput(current?: number) {
	const times =
		TIMES.includes(current ?? -1) || current === undefined
			? TIMES
			: [...TIMES, current].sort((a, b) => a - b);
	const chosen = current ?? 60 * S;
	return labelled({
		label: "Delete after",
		key: "after",
		input: selectInput({
			type: "select",
			options: times.map((t) => ({
				label: durationFormat(t),
				value: String(t),
				default: t === chosen,
			})),
		}),
	});
}

const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildVoice];

function onlyIn(defaults: string[] = []) {
	return labelled({
		label: "Only in",
		description: "Empty: every channel.",
		key: "only",
		input: selectInput({
			type: "channelSelect",
			channelTypes: TEXT_CHANNELS,
			min: 0,
			max: 25,
			required: false,
			defaults,
		}),
	});
}

function except(defaults: string[] = []) {
	return labelled({
		label: "Keep the messages of",
		description: "Members with these roles, like your moderators.",
		key: "except",
		input: selectInput({
			type: "roleSelect",
			min: 0,
			max: 25,
			required: false,
			defaults,
		}),
	});
}

/** The form a kind of rule is added with: several at once. */
function addForm(kind: Kind) {
	const many = { min: 1, max: 25 };
	const target = {
		channel: labelled({
			label: "Channels",
			key: "targets",
			input: selectInput({
				type: "channelSelect",
				channelTypes: TEXT_CHANNELS,
				...many,
			}),
		}),
		textonly: labelled({
			label: "Channels",
			description: "Links, files, images and embeds are kept.",
			key: "targets",
			input: selectInput({
				type: "channelSelect",
				channelTypes: TEXT_CHANNELS,
				...many,
			}),
		}),
		user: labelled({
			label: "Users or bots",
			key: "targets",
			input: selectInput({ type: "userSelect", ...many }),
		}),
		role: labelled({
			label: "Roles",
			key: "targets",
			input: selectInput({ type: "roleSelect", ...many }),
		}),
		prefix: labelled({
			label: "Starting with",
			description: "One per line. Upper and lower case must match.",
			key: "prefixes",
			input: textInput({
				style: "paragraph",
				placeholder: "!rank\nhttps://tenor.com/",
				maxLength: 1000,
			}),
		}),
	}[kind];
	const rest =
		kind === "channel" || kind === "textonly"
			? [except()]
			: kind === "prefix"
				? [onlyIn(), except()]
				: [onlyIn()];
	return modal<Msg>({
		title: ADD_OPTIONS[kind].title,
		keepDraft: false,
		items: [target, timeInput(), ...rest],
		on: { t: "create", kind },
	});
}

/** The form that changes a rule, or removes it. */
function editForm(r: AutodeleteRule) {
	const remove = labelled({
		label: "Remove this rule",
		key: "remove",
		input: checkbox(),
	});
	const title = "Change the rule";
	const on: Msg = { t: "save", id: r.id };
	if (typeof r.duration !== "number" || r.type === "counting")
		return modal<Msg>({
			title,
			keepDraft: false,
			items: [
				modalText(
					raw(
						`-# ${typeof r.duration !== "number" ? "Publishes every new announcement" : "Deletes"} in <#${channelsOf(r)![0]}>.`,
					),
				),
				remove,
			],
			on,
		});
	const one = (
		type: "channelSelect" | "userSelect" | "roleSelect",
		label: string,
		id: string,
	) =>
		labelled({
			label,
			key: "target",
			input:
				type === "channelSelect"
					? selectInput({
							type,
							channelTypes: TEXT_CHANNELS,
							defaults: [id],
						})
					: selectInput({ type, defaults: [id] }),
		});
	const excepted = r.apply_roles?.exclude ?? [];
	const items = (() => {
		switch (r.type) {
			case "channel":
			case "textonly":
				return [
					one("channelSelect", "Channel", r.channel),
					timeInput(r.duration),
					except(excepted),
				];
			case "user":
				return [
					one("userSelect", "User or bot", r.user),
					timeInput(r.duration),
					onlyIn(r.only_channels),
				];
			case "role":
				return [
					one("roleSelect", "Role", r.role),
					timeInput(r.duration),
					onlyIn(r.only_channels),
				];
			case "prefix":
				return [
					labelled({
						label: "Starting with",
						key: "prefix",
						input: textInput({ value: r.prefix, maxLength: 200 }),
					}),
					timeInput(r.duration),
					onlyIn(r.only_channels),
					except(excepted),
				];
		}
	})();
	return modal<Msg>({
		title,
		keepDraft: false,
		items: [...items, remove],
		on,
	});
}

// ---------------------------------------------------------------- answering

const warn = (text: string) =>
	reply(raw(text), { visibility: "private", tone: "warning" });

/** What a form says about where, and whom to spare. */
function scope(ctx: Ctx) {
	const fields = ctx.input?.fields;
	const only = fields?.has("only") ? ctx.input!.chosen("only") : [];
	const exclude = fields?.has("except") ? ctx.input!.chosen("except") : [];
	return {
		...(only.length ? { only_channels: only } : {}),
		...(exclude.length
			? { apply_roles: { exclude, include_only: [] } }
			: {}),
	};
}

function after(ctx: Ctx): number {
	const ms = Number(ctx.input?.chosen("after")[0]);
	return Number.isFinite(ms) && ms > 0 ? ms : 60 * S;
}

function newRules(kind: Kind, ctx: Ctx): AutodeleteRuleNoID[] {
	const duration = after(ctx);
	const extra = scope(ctx);
	if (kind === "prefix")
		return [
			...new Set(
				ctx
					.input!.text("prefixes")
					.split("\n")
					.map((p) => p.trim())
					.filter((p) => p),
			),
		].map((prefix) => ({ type: "prefix", prefix, duration, ...extra }));
	return ctx.input!.chosen("targets").map((id): AutodeleteRuleNoID => {
		switch (kind) {
			case "channel":
			case "textonly":
				return { type: kind, channel: id, duration, ...extra };
			case "user":
				return { type: "user", user: id, duration, ...extra };
			case "role":
				return { type: "role", role: id, duration, ...extra };
		}
	});
}

/** The rule as the edit form left it. */
function edited(r: AutodeleteRule, ctx: Ctx): AutodeleteRule {
	const { only_channels: _o, apply_roles: _a, ...base } = r;
	const target = ctx.input!.fields.has("target")
		? ctx.input!.chosen("target")[0]
		: undefined;
	const next = {
		...base,
		duration: after(ctx),
		...scope(ctx),
	} as AutodeleteRule;
	switch (next.type) {
		case "channel":
		case "textonly":
			if (target && target !== next.channel) {
				next.channel = target;
				delete next.paused_channels;
			}
			break;
		case "user":
			if (target) next.user = target;
			break;
		case "role":
			if (target) next.role = target;
			break;
		case "prefix": {
			const prefix = ctx.input!.text("prefix").trim();
			if (prefix) next.prefix = prefix;
			break;
		}
	}
	return next;
}

const TAG = {
	settings: "a",
	filter: "f",
	add: "n",
	create: "c",
	edit: "e",
	save: "s",
	page: "p",
} as const;

export const autodeletePanel = element<State, Msg>({
	kind: "AUTODELETE",
	requires: { guild: true, runner: ["manage_bot", "manage_messages"] },
	encode(msg) {
		switch (msg.t) {
			case "settings":
			case "filter":
			case "add":
				return [TAG[msg.t]];
			case "create":
				return [TAG.create, msg.kind];
			case "edit":
			case "save":
				return [TAG[msg.t], String(msg.id)];
			case "page":
				return [TAG.page, String(msg.to)];
		}
	},
	decode([tag, a]) {
		switch (tag) {
			case TAG.settings:
				return { t: "settings" };
			// a select's choice comes after its tag
			case TAG.filter:
				return { t: "filter", ...(a ? { channel: a } : {}) };
			case TAG.add:
			case TAG.create: {
				const kind = KINDS.find((k) => k === a);
				if (tag === TAG.create)
					return kind ? { t: "create", kind } : undefined;
				return { t: "add", ...(kind ? { kind } : {}) };
			}
			case TAG.edit:
			case TAG.save:
			case TAG.page: {
				const n = Number(a);
				if (!Number.isInteger(n) || n < 0) return undefined;
				return tag === TAG.page
					? { t: "page", to: n }
					: { t: tag === TAG.edit ? "edit" : "save", id: n };
			}
			default:
				return undefined;
		}
	},
	render,
	async update(state, msg, ctx) {
		const guildId = ctx.guild!.id;
		const fresh = async (more: Partial<State> = {}): Promise<State> => ({
			...state,
			rules: await listRules(guildId),
			...more,
		});
		switch (msg.t) {
			case "settings":
				return {
					response: warn(
						"UX proposal: the settings panel this goes back to isn't built yet.",
					),
				};
			case "filter":
				return { state: await fresh({ filter: msg.channel, page: 0 }) };
			case "page":
				return { state: await fresh({ page: msg.to }) };
			case "add":
				return msg.kind ? { modal: addForm(msg.kind) } : {};
			case "edit": {
				const r = (await listRules(guildId)).find(
					(x) => x.id === msg.id,
				);
				if (!r)
					return {
						state: await fresh(),
						response: warn("That rule was removed already."),
					};
				return { modal: editForm(r) };
			}
			case "create": {
				const rules = newRules(msg.kind, ctx);
				const { added, limit } = await addRules(guildId, rules);
				const next = await fresh();
				// the new rules are on the last page
				next.page = Math.max(
					0,
					Math.ceil(shown(next).length / PAGE) - 1,
				);
				return added < rules.length
					? {
							state: next,
							response: warn(
								`Added ${added} of ${rules.length}: a server can have ${limit} rules. Remove the ones you don't use, or ask on the support server: <https://interpunct.info/support>`,
							),
						}
					: { state: next };
			}
			case "save": {
				const r = (await listRules(guildId)).find(
					(x) => x.id === msg.id,
				);
				if (!r)
					return {
						state: await fresh(),
						response: warn("That rule was removed already."),
					};
				if (ctx.input?.checked("remove"))
					await removeRule(guildId, r.id);
				else await replaceRule(guildId, edited(r, ctx));
				return { state: await fresh() };
			}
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
			"Set up the rules that delete messages a set time after they're sent: a panel of the rules, to add, change, remove and filter them.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
	},
	args: {},
	requires: { guild: true, runner: ["manage_bot", "manage_messages"] },
	async run(ctx) {
		return autodeletePanel.create(
			ctx,
			{ rules: await listRules(ctx.guild!.id), page: 0 },
			{ visibility: "private" },
		);
	},
});
