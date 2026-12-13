// UX PROPOSAL (branch only): /settings, the one place for everything inter·punct is set up
// with on a server. The first page lists each area with where it stands (the welcome
// message's channel, how many ranks, …) and a → button; → turns the same private
// message into that area's panel, and its "‹ All settings" turns it back. The General page
// holds what /set used to (the prefix, the bot manager role, who sees errors, fun).
//
// Each area's own command stays as a shortcut to its page (/ticket, /quickrank,
// /autodelete, /command, /msgs setup, /panel): typing the name you remember opens it in
// one step, and /settings is where you find them all.

import {
	button,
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
	roleSelect,
	row,
	section,
	select,
	separator,
	textBlock,
	textInput,
	type Command,
	type Ctx,
	type Requires,
	type Response,
} from "../../framework";
import { checkRequires } from "../../framework/requires";
import { globalConfig } from "../../../config";
import { autodeletePage, autodeleteSummary } from "../autodelete/panel";
import { repliesPage, repliesSummary } from "../customCommands/panel";
import { roleButtonsPage } from "../panels/builder";
import { quickrankPage, quickrankSummary } from "../quickrank/panel";
import { ticketsPage, ticketsSummary } from "../tickets/panel";
import { welcomePage, welcomeSummary } from "../welcome/panel";
import {
	getUnknownCommandMessages,
	setCommandErrors,
	setFunEnabled,
	setManageBotRole,
	setPrefix,
	setUnknownCommandMessages,
	type Audience,
} from "./storage";

const manageBot: Requires = { guild: true, runner: ["manage_bot"] };

type Area =
	| "welcome"
	| "tickets"
	| "quickrank"
	| "autodelete"
	| "replies"
	| "rolebuttons"
	| "general";

type AreaDef = {
	icon: string;
	name: string;
	/** what it's for, when the summary doesn't say */
	about: string;
	open: (ctx: Ctx) => Promise<Response>;
	summary?: (ctx: Ctx) => Promise<string>;
	/** besides manage_bot */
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
	"replies",
	"rolebuttons",
	"general",
];

// ---------------------------------------------------------------- the first page

type HomeState = { lines: Partial<Record<Area, string>> };
type HomeMsg = { t: "open"; a: Area };

const AREA_TAG: Record<Area, string> = {
	welcome: "w",
	tickets: "t",
	quickrank: "q",
	autodelete: "d",
	replies: "r",
	rolebuttons: "b",
	general: "g",
};

async function homeState(ctx: Ctx): Promise<HomeState> {
	const lines: HomeState["lines"] = {};
	await Promise.all(
		ORDER.map(async (a) => {
			const s = AREAS[a].summary;
			if (s) lines[a] = await s(ctx);
		}),
	);
	return { lines };
}

export const settingsHome = element<HomeState, HomeMsg>({
	kind: "SETTINGS",
	openedBy: { slash: "settings" },
	requires: manageBot,
	encode: (msg) => [AREA_TAG[msg.a]],
	decode([tag]) {
		const a = ORDER.find((x) => AREA_TAG[x] === tag);
		return a ? { t: "open", a } : undefined;
	},
	render: (state, ctx) =>
		layout<HomeMsg>([
			textBlock(
				raw(
					`## inter·punct settings\n-# For ${escapeNoPings((ctx.guild && ctx.guilds.guildName(ctx.guild.id)) ?? "this server")}. Each one's own command opens it too, like \`/quickrank\`.`,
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

/** The first page in place of the pressed message: every page's "‹ All settings". */
export async function openSettings(ctx: Ctx): Promise<Response> {
	return settingsHome.swapIn(ctx, await homeState(ctx));
}

// ---------------------------------------------------------------- General

type GeneralState = {
	prefix: string;
	/** the bot manager role, or "" */
	role: string;
	errors: Audience;
	unknown: Audience;
	fun: boolean;
};
type GeneralMsg =
	| { t: "back" }
	| { t: "prefix" }
	| { t: "fun" }
	| { t: "role"; values: string[] }
	| { t: "errors" | "unknown"; values: string[] };

const AUDIENCE: { value: Audience; label: string; description: string }[] = [
	{ value: "always", label: "Everyone", description: "The default" },
	{
		value: "admins",
		label: "Admins",
		description: "Manage Server or the bot manager role",
	},
	{ value: "never", label: "Nobody", description: "Nothing is said" },
];

const code = (s: string) => "`" + s.replace(/`/g, "ˋ") + "`";

async function generalState(ctx: Ctx): Promise<GeneralState> {
	const s = ctx.guild!.settings;
	return {
		prefix: await s.getPrefix(),
		role: (await s.getManageBotRole()).role,
		errors: await s.getCommandErrors(),
		unknown: await getUnknownCommandMessages(ctx.guild!.id),
		fun: await s.getFunEnabled(),
	};
}

async function generalSummary(ctx: Ctx): Promise<string> {
	const g = await generalState(ctx);
	return `Prefix ${code(g.prefix)} · fun ${g.fun ? "on" : "off"}${g.role ? ` · managers: <@&${g.role}>` : ""}`;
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
	role: "r",
	errors: "e",
	unknown: "u",
} as const;

export const generalPanel = element<GeneralState, GeneralMsg>({
	kind: "SETTINGSGEN",
	openedBy: { slash: "settings" },
	requires: manageBot,
	encode: (msg) => [GTAG[msg.t]],
	decode([tag, ...values]) {
		const t = (Object.keys(GTAG) as GeneralMsg["t"][]).find(
			(k) => GTAG[k] === tag,
		);
		if (!t) return undefined;
		if (t === "role" || t === "errors" || t === "unknown")
			return { t, values };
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
						"**Who can change settings**\n-# Members with Manage Server, and this role:",
					),
				),
				row<GeneralMsg>(
					roleSelect<GeneralMsg>({
						placeholder: "No role: only Manage Server",
						min: 0,
						max: 1,
						defaults: s.role ? [s.role] : [],
						on: { t: "role", values: [] },
					}),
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
		const guildId = ctx.guild!.id;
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
			case "role": {
				const role = msg.values[0] ?? "";
				await setManageBotRole(guildId, role);
				return { state: { ...state, role } };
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

async function generalPage(ctx: Ctx): Promise<Response> {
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
	requires: manageBot,
	async run(ctx) {
		return settingsHome.create(ctx, await homeState(ctx), {
			visibility: "private",
		});
	},
});
