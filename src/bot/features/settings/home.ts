// /settings, the one place for everything inter·punct is set up
// with on a server. The first page lists each area with where it stands (the welcome
// message's channel, how many ranks, …) and a → button; → turns the same private
// message into that area's panel, and its "‹ All settings" turns it back. The General page
// holds the prefix, who sees errors and unknown commands, and fun.
//
// Each area's own command stays as a shortcut to its page (/ticket, /quickrank,
// /autodelete, /msgs pinbottom, /autoban, /command, /msgs setup, /panel): typing the name
// you remember opens it in one step, and /settings is where you find them all.

import { keysOf } from "../../../lib/safekeys";
import {
	button,
	inactive,
	nameCommand,
	checkRequires,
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
	type SettingsArea,
	type Audience,
	type Response,
	code,
	manageServer,
	typedCommand,
} from "../../framework";
import { globalConfig } from "../../../config";
import {
	saveCommandErrorsAudience,
	saveFunEnabled,
	savePrefix,
	saveUnknownCommandsAudience,
} from "./storage";

/** The General area: the settings feature's own. */
export const generalArea: SettingsArea = {
	id: "general",
	tag: "g",
	icon: "⚙️",
	name: "General",
	about: "The prefix, who can change settings, error messages, fun.",
	order: 90,
	open: (ctx) => generalPage(ctx),
	summary: (ctx) => generalSummary(ctx),
};

/** Why the presser can't open the area (besides Manage Server), if they can't. */
async function areaDenial(d: SettingsArea, ctx: GuildCtx) {
	if (!d.requires) return undefined;
	const denied = await checkRequires(d.requires, ctx, {
		ownerIds: globalConfig.owners,
		action: `open ${d.name}`,
	});
	return denied
		? reply(denied, { visibility: "private", tone: "warning" })
		: undefined;
}

const areaOfTag = (ctx: GuildCtx, tag: string | undefined) =>
	ctx.features.settingsAreas.find((a) => a.tag === tag);

// ---------------------------------------------------------------- the first page

type HomeState = {
	/** each area's summary, by its id */
	lines: Partial<Record<string, string>>;
	/** /quickrank as the reader types it (nameCommand); older stored panels have none */
	example?: string;
};
/** `tag`: the area's (SettingsArea.tag) */
type HomeMsg = { t: "open"; tag: string };

async function homeState(ctx: GuildCtx): Promise<HomeState> {
	const lines: HomeState["lines"] = {};
	await Promise.all(
		ctx.features.settingsAreas.map(async (d) => {
			if (d.summary) lines[d.id] = await d.summary(ctx);
		}),
	);
	return {
		lines,
		// quickrank's area opens with /quickrank
		example: (
			await nameCommand(ctx, { slash: "quickrank", text: "quickrank" })
		).markdown,
	};
}

export const settingsHome = element<HomeState, HomeMsg, InServer>({
	kind: "SETTINGS",
	home: (ctx) => homeState(ctx),
	openedBy: { slash: "settings" },
	requires: manageServer,
	encode: (msg) => [msg.tag],
	decode: ([tag]) => (tag === undefined ? undefined : { t: "open", tag }),
	render: (state, ctx) =>
		layout<HomeMsg>([
			textBlock(
				raw(
					`## inter·punct settings\n-# For ${escapeNoPings((ctx.guild && ctx.guilds.guildName(ctx.guild.id)) ?? "this server")}. Each one's own command opens it too, like ${state.example ?? "`/quickrank`"}.`,
				),
			),
			container<HomeMsg>(
				{},
				ctx.features.settingsAreas.flatMap((d) => {
					const line = Object.hasOwn(state.lines, d.id)
						? state.lines[d.id]
						: undefined;
					return [
						...(d === generalArea ? [separator()] : []),
						section<HomeMsg>(
							[
								raw(
									`${d.icon} **${d.name}**\n-# ${line ?? d.about}`,
								),
							],
							button({
								label: "→",
								on: { t: "open", tag: d.tag },
							}),
						),
					];
				}),
			),
		]),
	async update(_state, msg, ctx) {
		const d = areaOfTag(ctx, msg.tag);
		if (!d) return { response: inactive() };
		return { response: (await areaDenial(d, ctx)) ?? (await d.open(ctx)) };
	},
});

/**
 * An area's page as its own private message, from a button on another message (help's
 * Open button): the area's checks first, as from the first page.
 */
export const openAreaButton = route({
	prefix: "SETTINGS_AREA",
	requires: manageServer,
	parse: ([tag]) => (tag === undefined ? undefined : { tag }),
	async handle(ctx, { tag }): Promise<Response> {
		const d = areaOfTag(ctx, tag);
		// a tag no area has: as a button that's no longer active
		if (!d) return inactive();
		const denied = await areaDenial(d, ctx);
		if (denied) return denied;
		const page = await d.open(ctx);
		// a page opens in place of the pressed message; here it's a new one
		return page.kind === "update"
			? reply(page.message, { visibility: "private" })
			: page;
	},
});

/** The button that opens an area's page: "Open Tickets". */
export function areaButton(d: SettingsArea): Button<never> {
	return button({
		label: "Open " + d.name,
		emoji: d.icon,
		style: "secondary",
		customId: openAreaButton.id(d.tag),
	});
}

/** The first page in place of the pressed message: every area page's "‹ All settings". */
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

/** User text in code style (the framework's code), as markdown. */
const inline = (s: string) => code(s).markdown;

async function generalState(ctx: GuildCtx): Promise<GeneralState> {
	const s = ctx.guild.settings;
	return {
		prefix: await s.loadPrefix(),
		errors: await s.loadCommandErrors(),
		unknown: await s.loadUnknownCommands(),
		fun: await s.loadFunEnabled(),
	};
}

async function generalSummary(ctx: GuildCtx): Promise<string> {
	const g = await generalState(ctx);
	return `Prefix ${inline(g.prefix)} · fun ${g.fun ? "on" : "off"}`;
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
	home: (ctx) => generalState(ctx),
	openedBy: { slash: "settings" },
	requires: manageServer,
	encode: (msg) => [GTAG[msg.t]],
	decode([tag, ...values]) {
		const t = keysOf(GTAG).find((k) => GTAG[k] === tag);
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
							`**Prefix:** ${inline(s.prefix)}\n-# Typed before text commands, like ${inline(typedCommand(s.prefix, "help"))}. Mentioning inter·punct always works too.`,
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
				await savePrefix(guildId, prefix);
				return { state: { ...state, prefix } };
			}
			case "errors":
			case "unknown": {
				const to = AUDIENCE.find(
					(o) => o.value === msg.values[0],
				)?.value;
				if (!to) return {};
				if (msg.t === "errors")
					await saveCommandErrorsAudience(guildId, to);
				else await saveUnknownCommandsAudience(guildId, to);
				return { state: { ...state, [msg.t]: to } };
			}
			case "fun":
				await saveFunEnabled(guildId, !state.fun);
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
