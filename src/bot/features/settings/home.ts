// /settings, the one place for everything inter·punct is set up
// with on a server. The first page lists each area with where it stands (the welcome
// message's channel, how many ranks, …) and a → button; → turns the same private
// message into that area's panel, and its "‹ All settings" turns it back. The General page
// holds the prefix, who sees errors and unknown commands, and fun.
//
// Each area's own command stays as a shortcut to its page (/ticket, /quickrank,
// /autodelete, /msgs pinbottom, /autoban, /command, /msgs setup, /panel): typing the name
// you remember opens it in one step, and /settings is where you find them all.

import {
	button,
	callOf,
	command,
	container,
	element,
	escapeNoPings,
	labelled,
	layout,
	modal,
	modalText,
	raw,
	reply,
	route,
	row,
	section,
	select,
	separator,
	textBlock,
	textInput,
	type Button,
	type Command,
	type GuildCtx,
	type InServer,
	type Requires,
	type Response,
} from "../../framework";
import { checkRequires } from "../../framework/requires";
import { globalConfig } from "../../../config";
import { autobanPage, autobanSummary } from "../autoban/panel";
import { autodeletePage, autodeleteSummary } from "../autodelete/panel";
import { repliesPage, repliesSummary } from "../custom-commands/panel";
import { roleButtonsPage } from "../panels/builder";
import { pinbottomPage, pinbottomSummary } from "../pinbottom/panel";
import {
	panelCommand as quickrankCommand,
	quickrankPage,
	quickrankSummary,
} from "../quickrank/panel";
import { ticketsPage, ticketsSummary } from "../tickets/panel";
import { welcomePage, welcomeSummary } from "../welcome/panel";
import {
	getUnknownCommandMessages,
	setCommandErrors,
	setFunEnabled,
	setPrefix,
	setUnknownCommandMessages,
	type Audience,
} from "./storage";

const manageServer: InServer = { guild: true, runner: ["manage_server"] };

export type Area =
	| "welcome"
	| "tickets"
	| "quickrank"
	| "autodelete"
	| "pinbottom"
	| "autoban"
	| "replies"
	| "rolebuttons"
	| "general";

type AreaDef = {
	icon: string;
	name: string;
	/** what it's for, when the summary doesn't say */
	about: string;
	open: (ctx: GuildCtx) => Promise<Response>;
	summary?: (ctx: GuildCtx) => Promise<string>;
	/** besides manage_server */
	requires?: Requires;
};

const AREAS: Record<Area, AreaDef> = {
	welcome: {
		icon: "👋",
		name: "Welcome and goodbye",
		about: "Messages when someone joins or leaves.",
		open: welcomePage,
		summary: welcomeSummary,
	},
	tickets: {
		icon: "🎫",
		name: "Tickets",
		about: "Private channels for members to talk to staff.",
		open: ticketsPage,
		summary: ticketsSummary,
	},
	quickrank: {
		icon: "⭐",
		name: "Ranks",
		about: "Roles moderators give with a reaction or from the menu.",
		open: quickrankPage,
		summary: quickrankSummary,
	},
	autodelete: {
		icon: "🗑️",
		name: "Autodelete",
		about: "Delete messages a set time after they're sent.",
		open: autodeletePage,
		summary: autodeleteSummary,
		requires: { guild: true, runner: ["manage_messages"] },
	},
	pinbottom: {
		icon: "📌",
		name: "Kept at the bottom",
		about: "A message posted again after each new message, so it's always the last.",
		open: pinbottomPage,
		summary: pinbottomSummary,
	},
	autoban: {
		icon: "🚫",
		name: "Autoban",
		about: "Ban anyone who joins with certain words in their name.",
		open: autobanPage,
		summary: autobanSummary,
		requires: { guild: true, runner: ["ban_members"] },
	},
	replies: {
		icon: "💬",
		name: "Saved replies",
		about: "Answers anyone can type after the prefix.",
		open: repliesPage,
		summary: repliesSummary,
	},
	rolebuttons: {
		icon: "🔘",
		name: "Role buttons",
		about: "Post a message with buttons members press to get roles. To change one: Apps → interpunct → Edit buttons on it.",
		open: roleButtonsPage,
	},
	general: {
		icon: "⚙️",
		name: "General",
		about: "The prefix, who can change settings, error messages, fun.",
		open: (ctx) => generalPage(ctx),
		summary: generalSummary,
	},
};
const ORDER: Area[] = [
	"welcome",
	"tickets",
	"quickrank",
	"autodelete",
	"pinbottom",
	"autoban",
	"replies",
	"rolebuttons",
	"general",
];

// ---------------------------------------------------------------- the first page

type HomeState = {
	lines: Partial<Record<Area, string>>;
	/** /quickrank as the reader types it (callOf); older stored panels have none */
	example?: string;
};
type HomeMsg = { t: "open"; a: Area };

const AREA_TAG: Record<Area, string> = {
	welcome: "w",
	tickets: "t",
	quickrank: "q",
	autodelete: "d",
	pinbottom: "p",
	autoban: "x",
	replies: "r",
	rolebuttons: "b",
	general: "g",
};

async function homeState(ctx: GuildCtx): Promise<HomeState> {
	const lines: HomeState["lines"] = {};
	await Promise.all(
		ORDER.map(async (a) => {
			const s = AREAS[a].summary;
			if (s) lines[a] = await s(ctx);
		}),
	);
	return {
		lines,
		example: (await callOf(ctx, quickrankCommand)).markdown,
	};
}

export const settingsHome = element<HomeState, HomeMsg, InServer>({
	kind: "SETTINGS",
	openedBy: { slash: "settings" },
	requires: manageServer,
	encode: (msg) => [AREA_TAG[msg.a]],
	decode([tag]) {
		const a = ORDER.find((x) => AREA_TAG[x] === tag);
		return a ? { t: "open", a } : undefined;
	},
	render: (state, ctx) =>
		layout<HomeMsg>([
			textBlock(
				raw(
					`## inter·punct settings\n-# For ${escapeNoPings((ctx.guild && ctx.guilds.guildName(ctx.guild.id)) ?? "this server")}. Each one's own command opens it too, like ${state.example ?? "`/quickrank`"}.`,
				),
			),
			container<HomeMsg>(
				{},
				ORDER.flatMap((a) => {
					const d = AREAS[a];
					const line = state.lines[a];
					return [
						...(a === "general" ? [separator()] : []),
						section<HomeMsg>(
							[
								raw(
									`${d.icon} **${d.name}**\n-# ${line ?? d.about}`,
								),
							],
							button({
								label: "→",
								on: { t: "open", a },
							}),
						),
					];
				}),
			),
		]),
	async update(_state, msg, ctx) {
		const d = AREAS[msg.a];
		if (d.requires) {
			const denied = await checkRequires(d.requires, ctx, {
				ownerIds: globalConfig.owners,
				action: `open ${d.name}`,
			});
			if (denied)
				return {
					response: reply(denied, {
						visibility: "private",
						tone: "warning",
					}),
				};
		}
		return { response: await d.open(ctx) };
	},
});

/** Each area's id and name, for the website's "In Discord: /settings → Tickets" lines. */
export const SETTINGS_AREAS: readonly { id: Area; name: string }[] = ORDER.map(
	(id) => ({ id, name: AREAS[id].name }),
);

/** Whether `id` names a settings area (a help entry's `panel`). */
export function isArea(id: string): id is Area {
	return (ORDER as string[]).includes(id);
}

/**
 * An area's page as its own private message, from a button on another message (help's
 * Open button): the area's checks first, as from the first page.
 */
export const openAreaButton = route({
	prefix: "SETTINGS_AREA",
	requires: manageServer,
	parse([tag]) {
		const a = ORDER.find((x) => AREA_TAG[x] === tag);
		return a ? { a } : undefined;
	},
	async handle(ctx, { a }): Promise<Response> {
		const d = AREAS[a];
		if (d.requires) {
			const denied = await checkRequires(d.requires, ctx, {
				ownerIds: globalConfig.owners,
				action: `open ${d.name}`,
			});
			if (denied)
				return reply(denied, {
					visibility: "private",
					tone: "warning",
				});
		}
		const page = await d.open(ctx);
		// a page opens in place of the pressed message; here it's a new one
		return page.kind === "update"
			? reply(page.message, { visibility: "private" })
			: page;
	},
});

/** Where an area stands on this server ("On, in #tickets"), when it says. */
export async function areaSummary(
	ctx: GuildCtx,
	area: Area,
): Promise<string | undefined> {
	return await AREAS[area].summary?.(ctx);
}

/** The button that opens an area's page: "Open Tickets". */
export function areaButton(area: Area): Button<never> {
	const d = AREAS[area];
	return button({
		label: "Open " + d.name,
		emoji: d.icon,
		style: "secondary",
		customId: openAreaButton.id(AREA_TAG[area]),
	});
}

/** The first page in place of the pressed message: every page's "‹ All settings" (open.ts). */
export async function openSettings(ctx: GuildCtx): Promise<Response> {
	return settingsHome.swapIn(ctx, await homeState(ctx));
}

// ---------------------------------------------------------------- General

type GeneralState = {
	prefix: string;
	errors: Audience;
	unknown: Audience;
	fun: boolean;
};
type GeneralMsg =
	| { t: "back" }
	| { t: "prefix" }
	| { t: "fun" }
	| { t: "errors" | "unknown"; values: string[] };

const AUDIENCE: { value: Audience; label: string; description: string }[] = [
	{ value: "always", label: "Everyone", description: "The default" },
	{
		value: "admins",
		label: "Admins",
		description: "Members with Manage Server",
	},
	{ value: "never", label: "Nobody", description: "Nothing is said" },
];

const code = (s: string) => "`" + s.replace(/`/g, "ˋ") + "`";

async function generalState(ctx: GuildCtx): Promise<GeneralState> {
	const s = ctx.guild.settings;
	return {
		prefix: await s.getPrefix(),
		errors: await s.getCommandErrors(),
		unknown: await getUnknownCommandMessages(ctx.guild.id),
		fun: await s.getFunEnabled(),
	};
}

async function generalSummary(ctx: GuildCtx): Promise<string> {
	const g = await generalState(ctx);
	return `Prefix ${code(g.prefix)} · fun ${g.fun ? "on" : "off"}`;
}

function audienceSelect(on: GeneralMsg, current: Audience, what: string) {
	return select<GeneralMsg>({
		placeholder: what,
		options: AUDIENCE.map((o) => ({
			label: `${what}: ${o.label}`,
			value: o.value,
			description: o.description,
			default: o.value === current,
		})),
		on,
	});
}

const GTAG = {
	back: "b",
	prefix: "p",
	fun: "f",
	errors: "e",
	unknown: "u",
} as const;

export const generalPanel = element<GeneralState, GeneralMsg, InServer>({
	kind: "SETTINGSGEN",
	openedBy: { slash: "settings" },
	requires: manageServer,
	encode: (msg) => [GTAG[msg.t]],
	decode([tag, ...values]) {
		const t = (Object.keys(GTAG) as GeneralMsg["t"][]).find(
			(k) => GTAG[k] === tag,
		);
		if (!t) return undefined;
		if (t === "errors" || t === "unknown") return { t, values };
		return { t };
	},
	render: (s) =>
		layout<GeneralMsg>([
			row<GeneralMsg>(
				button({ label: "‹ All settings", on: { t: "back" } }),
			),
			textBlock(raw("## ⚙️ General")),
			container<GeneralMsg>({}, [
				section<GeneralMsg>(
					[
						raw(
							`**Prefix:** ${code(s.prefix)}\n-# Typed before text commands, like ${code(s.prefix + "help")}. Mentioning inter·punct always works too.`,
						),
					],
					button({ label: "Change", on: { t: "prefix" } }),
				),
				separator(),
				textBlock(
					raw(
						"**Who can change settings:** members with Manage Server.\n-# A server admin gives it to a role in Server Settings → Roles.",
					),
				),
				separator(),
				textBlock(
					raw(
						"**Text commands that go wrong**\n-# Who sees an error, and who is told a command doesn't exist. Slash commands always tell the person who used them.",
					),
				),
				row<GeneralMsg>(
					audienceSelect(
						{ t: "errors", values: [] },
						s.errors,
						"Errors",
					),
				),
				row<GeneralMsg>(
					audienceSelect(
						{ t: "unknown", values: [] },
						s.unknown,
						"Unknown commands",
					),
				),
				separator(),
				section<GeneralMsg>(
					[
						raw(
							`**Fun commands and games:** ${s.fun ? "on" : "off"}\n-# Games already posted keep working either way.`,
						),
					],
					button({
						label: s.fun ? "Turn off" : "Turn on",
						on: { t: "fun" },
					}),
				),
			]),
		]),
	async update(state, msg, ctx) {
		const guildId = ctx.guild.id;
		switch (msg.t) {
			case "back":
				return { response: await openSettings(ctx) };
			case "prefix": {
				if (!ctx.input?.fields.has("prefix"))
					return {
						modal: modal<GeneralMsg>({
							title: "Prefix",
							items: [
								labelled({
									label: "Prefix for text commands",
									description:
										"Like ! or ip! (the default). Spaces at the ends are removed.",
									key: "prefix",
									input: textInput({
										value: state.prefix,
										maxLength: 20,
									}),
								}),
								modalText(
									raw(
										"-# If people forget it, mentioning inter·punct works as a prefix whatever it is.",
									),
								),
							],
							on: { t: "prefix" },
						}),
					};
				const prefix = ctx.input.text("prefix").trim();
				if (!prefix)
					return {
						response: reply(raw("The prefix can't be empty."), {
							visibility: "private",
							tone: "warning",
						}),
					};
				await setPrefix(guildId, prefix);
				return { state: { ...state, prefix } };
			}
			case "errors":
			case "unknown": {
				const to = AUDIENCE.find(
					(o) => o.value === msg.values[0],
				)?.value;
				if (!to) return {};
				if (msg.t === "errors") await setCommandErrors(guildId, to);
				else await setUnknownCommandMessages(guildId, to);
				return {
					state: {
						...state,
						[msg.t === "errors" ? "errors" : "unknown"]: to,
					},
				};
			}
			case "fun":
				await setFunEnabled(guildId, !state.fun);
				return { state: { ...state, fun: !state.fun } };
		}
	},
});

async function generalPage(ctx: GuildCtx): Promise<Response> {
	return generalPanel.swapIn(ctx, await generalState(ctx));
}

export const settingsCommand: Command = command({
	name: "settings",
	docs: {
		path: "/help/settings",
		usage: "settings",
		description:
			"Everything inter·punct is set up with on this server, in one panel: welcome messages, tickets, ranks, autodelete, saved replies, role buttons, and the prefix and other general settings.",
		slashDescription:
			"Everything inter·punct does on this server, in one panel: welcome messages, tickets, ranks and more.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
	},
	args: {},
	requires: manageServer,
	async run(ctx) {
		return settingsHome.create(ctx, await homeState(ctx), {
			visibility: "private",
		});
	},
});
