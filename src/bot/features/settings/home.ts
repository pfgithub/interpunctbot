// /settings, the one place for everything inter·punct is set up
// with on a server. The first page lists each area with where it stands (the welcome
// message's channel, how many ranks, …) and a → button; → turns the same private
// message into that area's panel, and its "‹ All settings" turns it back. Areas whose
// summary has a ⚠️ are listed first, in an orange "Needs fixing" card; an area with no
// state (Role buttons) is a button under the others. The General page holds the prefix,
// who sees errors and unknown commands, and fun.
//
// Each area's own command stays as a shortcut to its page (/ticket, /quickrank,
// /autodelete, /pinbottom, /autoban, /savedreplies, /welcome, /rolebuttons,
// /speedrun-setup): typing the name
// you remember opens it in one step, and /settings is where you find them all.

import { keysOf } from "../../../lib/safekeys";
import {
	ACCENT,
	code,
	inlineCode,
	areaHeader,
	button,
	inactive,
	nameCommand,
	areaDenial,
	command,
	container,
	element,
	escapeNoPings,
	labelled,
	layout,
	modal,
	modalText,
	reply,
	row,
	section,
	select,
	separator,
	textBlock,
	textInput,
	type Command,
	type GuildCtx,
	type InServer,
	type SettingsArea,
	type Audience,
	type Response,
	manageServer,
	typedCommand,
	fixedText,
	localize,
	userMarkdown,
	type Catalog,
	type Plain,
	type Text,
	type TextNode,
	treeText,
} from "../../framework";
import {
	saveCommandErrorsAudience,
	saveFunEnabled,
	savePrefix,
	saveUnknownCommandsAudience,
} from "./storage";
import { markdownOf } from "../../framework";

/** The General area: the settings feature's own. */
export const generalArea: SettingsArea = {
	id: "general",
	tag: "g",
	icon: "⚙️",
	name: (t) => t.settings.general.name,
	order: 90,
	open: (ctx) => generalPage(ctx),
	summary: (ctx) => generalSummary(ctx),
};

/**
 * The server's name in the first page's heading, as text that pings nobody. The page opens
 * only for Manage Server, which is checked on the cached server, so its name is known.
 */
function serverName(ctx: GuildCtx) {
	const name = ctx.guild && ctx.guilds.guildName(ctx.guild.id);
	if (name === undefined)
		throw new Error("settings: the server isn't cached");
	// escaped as the heading always was (escapeNoPings), so it's kept as markdown
	return userMarkdown(escapeNoPings(name));
}

/**
 * An area's summary as the first page's state holds it: its tree, or markdown (an area's
 * summary is markdown: code spans, channels).
 */
const storedLine = (line: TextNode | string): Text =>
	typeof line === "string" ? userMarkdown(line) : treeText(line);

/** An area's summary in the state: homeState gives one for each area that has a summary. */
function summaryIn(state: HomeState, d: SettingsArea): TextNode | string {
	const line = Object.hasOwn(state.lines, d.id)
		? state.lines[d.id]
		: undefined;
	if (line === undefined)
		throw new Error(
			`settings area ${d.id}: its summary isn't in the state`,
		);
	return line;
}

/** Whether an area's summary says something needs fixing: areas mark that with ⚠️. */
const needsFixing = (summary: Text) => markdownOf(summary).includes("⚠️");

const areaOfTag = (ctx: GuildCtx, tag: string | undefined) =>
	ctx.features.settingsAreas.find((a) => a.tag === tag);

// ---------------------------------------------------------------- the first page

type HomeState = {
	/**
	 * each area's summary, by its id: its tree, or its markdown in a panel opened before
	 * they were stored as trees
	 */
	lines: Partial<Record<string, TextNode | string>>;
	/** /quickrank as the reader types it (nameCommand); older stored panels have none */
	example?: string;
};
/** `tag`: the area's (SettingsArea.tag) */
type HomeMsg = { t: "open"; tag: string };

async function homeState(ctx: GuildCtx): Promise<HomeState> {
	const lines: HomeState["lines"] = {};
	await Promise.all(
		ctx.features.settingsAreas.map(async (d) => {
			if (!d.summary) return;
			const summary = await d.summary(ctx);
			// an Unlocalized summary (a test feature's) is markdown as written
			lines[d.id] =
				typeof summary === "string"
					? userMarkdown(summary).node
					: summary.node;
		}),
	);
	return {
		lines,
		// quickrank's area opens with /quickrank
		example: markdownOf(
			await nameCommand(ctx, { slash: "quickrank", text: "quickrank" }),
		),
	};
}

export const settingsHome = element<HomeState, HomeMsg, InServer>({
	kind: "SETTINGS",
	home: (ctx) => homeState(ctx),
	openedBy: { slash: "settings" },
	requires: manageServer,
	encode: (msg) => [msg.tag],
	decode: ([tag]) => (tag === undefined ? undefined : { t: "open", tag }),
	render: (state, ctx) => {
		const areas = ctx.features.settingsAreas;
		/** an area's line: its name and where it stands, and → */
		const line = (d: SettingsArea, summary: Text) =>
			section<HomeMsg>(
				[
					ctx.t.settings.home.area(
						d.icon,
						localize(d.name, ctx.t),
						summary,
					),
				],
				button({
					label: fixedText("→"),
					on: { t: "open", tag: d.tag },
				}),
			);
		const withState = areas.flatMap((d) =>
			d.about === undefined
				? [{ d, summary: storedLine(summaryIn(state, d)) }]
				: [],
		);
		const fixing = withState.filter((a) => needsFixing(a.summary));
		const others = withState.filter((a) => !fixing.includes(a));
		const general = others.filter((a) => a.d === generalArea);
		const stateless = areas.filter((d) => d.about !== undefined);
		return layout<HomeMsg>([
			textBlock(
				ctx.t.settings.home.heading(
					serverName(ctx),
					// stored markdown: the command as the reader typed it
					state.example === undefined
						? code("/quickrank")
						: userMarkdown(state.example),
				),
			),
			...(fixing.length
				? [
						container<HomeMsg>({ accent: ACCENT.warning }, [
							textBlock(ctx.t.settings.home.needsFixing),
							...fixing.map((a) => line(a.d, a.summary)),
						]),
					]
				: []),
			container<HomeMsg>({}, [
				...others
					.filter((a) => a.d !== generalArea)
					.map((a) => line(a.d, a.summary)),
				// no state to show: a button each, a component instead of three
				...(stateless.length
					? [
							row<HomeMsg>(
								...stateless.map((d) =>
									button<HomeMsg>({
										label: localize(d.name, ctx.t),
										emoji: d.icon,
										on: { t: "open", tag: d.tag },
									}),
								),
							),
						]
					: []),
				...general.flatMap((a) => [separator(), line(a.d, a.summary)]),
			]),
		]);
	},
	async update(_state, msg, ctx) {
		const d = areaOfTag(ctx, msg.tag);
		if (!d) return { response: inactive(ctx.t) };
		return { response: (await areaDenial(d, ctx)) ?? (await d.open(ctx)) };
	},
});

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
	| { t: "settings" }
	| { t: "prefix" }
	| { t: "fun" }
	| { t: "errors" | "unknown"; values: string[] };

const AUDIENCE: {
	value: Audience;
	label: (t: Catalog) => Plain;
	description: (t: Catalog) => Plain;
}[] = [
	{
		value: "always",
		label: (t) => t.settings.general.everyone,
		description: (t) => t.settings.general.everyoneDescription,
	},
	{
		value: "admins",
		label: (t) => t.settings.general.admins,
		description: (t) => t.settings.general.adminsDescription,
	},
	{
		value: "never",
		label: (t) => t.settings.general.nobody,
		description: (t) => t.settings.general.nobodyDescription,
	},
];

async function generalState(ctx: GuildCtx): Promise<GeneralState> {
	const s = ctx.guild.settings;
	return {
		prefix: await s.loadPrefix(),
		errors: await s.loadCommandErrors(),
		unknown: await s.loadUnknownCommands(),
		fun: await s.loadFunEnabled(),
	};
}

async function generalSummary(ctx: GuildCtx): Promise<Plain> {
	const g = await generalState(ctx);
	return ctx.t.settings.general.summary(inlineCode(g.prefix), g.fun);
}

function audienceSelect(
	t: Catalog,
	on: GeneralMsg,
	current: Audience,
	what: Plain,
) {
	return select<GeneralMsg>({
		placeholder: what,
		options: AUDIENCE.map((o) => ({
			label: t.settings.general.audienceOption(what, o.label(t)),
			value: o.value,
			description: o.description(t),
			default: o.value === current,
		})),
		on,
	});
}

const GTAG = {
	settings: "b",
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
	render: (s, ctx) =>
		layout<GeneralMsg>([
			...areaHeader<GeneralMsg>(ctx.t, generalArea, { t: "settings" }),
			container<GeneralMsg>({}, [
				section<GeneralMsg>(
					[
						ctx.t.settings.general.prefix(
							code(s.prefix),
							code(typedCommand(s.prefix, "help")),
						),
					],
					button({
						label: ctx.t.settings.general.change,
						on: { t: "prefix" },
					}),
				),
				separator(),
				textBlock(ctx.t.settings.general.whoCanChange),
				separator(),
				textBlock(ctx.t.settings.general.goneWrong),
				row<GeneralMsg>(
					audienceSelect(
						ctx.t,
						{ t: "errors", values: [] },
						s.errors,
						ctx.t.settings.general.errors,
					),
				),
				row<GeneralMsg>(
					audienceSelect(
						ctx.t,
						{ t: "unknown", values: [] },
						s.unknown,
						ctx.t.settings.general.unknownCommands,
					),
				),
				separator(),
				section<GeneralMsg>(
					[ctx.t.settings.general.fun(s.fun)],
					button({
						label: s.fun
							? ctx.t.settings.general.turnOff
							: ctx.t.settings.general.turnOn,
						on: { t: "fun" },
					}),
				),
			]),
		]),
	async update(state, msg, ctx) {
		const guildId = ctx.guild.id;
		switch (msg.t) {
			case "settings":
				return { response: await openSettings(ctx) };
			case "prefix": {
				if (!ctx.input?.fields.has("prefix"))
					return {
						modal: modal<GeneralMsg>({
							title: ctx.t.settings.general.prefixTitle,
							items: [
								labelled({
									label: ctx.t.settings.general.prefixLabel,
									description:
										ctx.t.settings.general
											.prefixDescription,
									key: "prefix",
									input: textInput({
										value: state.prefix,
										maxLength: 20,
									}),
								}),
								modalText(ctx.t.settings.general.prefixMention),
							],
							on: { t: "prefix" },
						}),
					};
				const prefix = ctx.input.text("prefix").trim();
				if (!prefix)
					return {
						response: reply(ctx.t.settings.general.prefixEmpty, {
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
		description: (t) => t.settings.command.description,
		slashDescription: (t) => t.settings.command.slashDescription,
		examples: [],
	},
	args: {},
	requires: manageServer,
	async run(ctx) {
		return settingsHome.create(ctx, await homeState(ctx), {
			visibility: "private",
		});
	},
});
