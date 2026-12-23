// `/speedrun-setup` (or `ip!speedrun setup`, and the /settings page): the server's
// speedrun.com game and the category /speedrun wr shows by default. Choose a game (a form:
// its page or short name), a menu of its categories, Turn off (with Turn back on until the
// next press). The old `speedrun set` and `speedrun disable` say where they went
// (commands.ts).
//
// A game typed in the form that can't be used (not a speedrun.com page, no such game, no
// full-game categories) is kept on the page with what's wrong, and fills the form the next
// time it opens; the stored game stays as it was, so the commands keep using it.

import { openSettings } from "../settings";
import {
	ACCENT,
	areaHeader,
	button,
	code,
	command,
	container,
	element,
	labelled,
	layout,
	modal,
	row,
	section,
	select,
	slashMention,
	textBlock,
	textInput,
	type Text,
	type Update,
	userMarkdown,
	userPlain,
	type Catalog,
	type Command,
	type Plain,
	type GuildCtx,
	type InServer,
	type Response,
	type SettingsArea,
	MAX_SELECT_OPTIONS,
	MAX_SELECT_OPTION_TEXT,
	manageServer,
	type Ctx,
} from "../../framework";
import * as api from "./api";
import { clearDefault, loadDefault, saveDefault } from "./storage";

/** The server's game as the page shows it; none: speedrun is off. */
type State = {
	game?: { id: string; name: string; url: string };
	/** the game's full-game categories */
	categories: { id: string; name: string }[];
	defaultId?: string;
	/** what was last typed in the form, when it couldn't be used, and why */
	tried?: { typed: string; problem: Tried };
	/** the game and category Turn off forgot, for Turn back on, until the next press */
	turnedOff?: { gameId: string; categoryId: string };
};

/** Why a game typed can't be used: not a page or short name, no such game, no categories. */
type Tried = "notAGame" | "noSuchGame" | "noFullGame";

type Msg =
	| { t: "choose" }
	| { t: "category"; values: string[] }
	| { t: "off" }
	| { t: "on" }
	| { t: "settings" };

const requires: InServer = manageServer;

async function loadState(guildId: string): Promise<State> {
	const saved = await loadDefault(guildId);
	if (!saved) return { categories: [] };
	const game = await api.game(saved.gameId);
	return {
		game: {
			id: game.id,
			name: game.names.international,
			url: game.weblink,
		},
		categories: api
			.fullGame(game.categories.data)
			.map((c) => ({ id: c.id, name: c.name })),
		defaultId: saved.categoryId,
	};
}

/** The game's page address or short name, as its abbreviation (the end of the address). */
function abbreviationOf(typed: string): string | undefined {
	return /[A-Za-z0-9_]+(?=\/?(?:[?#].*)?$)/.exec(typed.trim())?.[0];
}

/** What's wrong with the game typed. */
function triedProblem(
	t: Catalog,
	tried: NonNullable<State["tried"]>,
): Text | Plain {
	const said = t.speedrun.panel;
	switch (tried.problem) {
		case "notAGame":
			return said.notAGame;
		case "noSuchGame":
			return said.noSuchGame(code(abbreviationOf(tried.typed) ?? ""));
		case "noFullGame":
			return said.noFullGame;
	}
}

function render(state: State, ctx: Ctx) {
	const { game, categories } = state;
	const wr = slashMention("speedrun wr");
	const t = ctx.t.speedrun.panel;
	const tried = state.tried && [
		textBlock(
			t.tried(code(state.tried.typed), triedProblem(ctx.t, state.tried)),
		),
	];
	return layout<Msg>([
		...areaHeader<Msg>(ctx.t, speedrunArea, { t: "settings" }, t.intro(wr)),
		...(state.turnedOff
			? [
					section<Msg>(
						t.turnedOff,
						button({
							label: t.turnBackOn,
							emoji: "↩️",
							on: { t: "on" },
						}),
					),
				]
			: []),
		game
			? container<Msg>({ accent: tried ? ACCENT.warning : ACCENT.on }, [
					section<Msg>(
						t.game(
							ctx.t.speedrun.cards.link(
								game.name,
								// speedrun.com's address, as it is
								userMarkdown(game.url),
							),
							wr,
						),
						button({
							label: t.changeGame,
							on: { t: "choose" },
						}),
					),
					...(categories.length
						? [
								row<Msg>(
									select({
										placeholder: t.defaultCategory,
										options: categories
											.slice(0, MAX_SELECT_OPTIONS)
											.map((c) => ({
												label: userPlain(
													c.name.slice(
														0,
														MAX_SELECT_OPTION_TEXT,
													),
												),
												value: c.id,
												default:
													c.id === state.defaultId,
											})),
										on: { t: "category", values: [] },
									}),
								),
							]
						: [textBlock(t.noCategories)]),
					...(tried ?? []),
				])
			: container<Msg>({ accent: tried ? ACCENT.warning : ACCENT.off }, [
					textBlock(t.noGame),
					...(tried ?? []),
				]),
		row<Msg>(
			...(game
				? [
						// Turn back on undoes it
						button<Msg>({
							label: t.turnOff,
							style: "secondary",
							on: { t: "off" },
						}),
					]
				: [
						button<Msg>({
							label: t.chooseGame,
							emoji: "🏁",
							style: "primary",
							on: { t: "choose" },
						}),
					]),
		),
	]);
}

/** The Choose a game form, filled with what was typed last when it couldn't be used. */
const form = (t: Catalog, typed: string | undefined) =>
	modal<Msg>({
		title: t.speedrun.panel.formTitle,
		items: [
			labelled({
				label: t.speedrun.panel.formLabel,
				description: t.speedrun.panel.formDescription,
				key: "game",
				input: textInput({
					maxLength: 200,
					placeholder: t.speedrun.panel.formPlaceholder,
					...(typed === undefined ? {} : { value: typed }),
				}),
			}),
		],
		on: { t: "choose" },
	});

export const speedrunPanel = element<State, Msg, InServer>({
	kind: "SPEEDRUN",
	home: (ctx) => loadState(ctx.guild.id),
	openedBy: { slash: "speedrun-setup", text: "speedrun setup" },
	requires,
	// "c" for the category menu, "g" for Choose a game (a form's fields come after its tag)
	encode: (msg) => [
		msg.t === "choose" ? "g" : msg.t === "on" ? "n" : msg.t[0]!,
	],
	decode([tag, ...values]) {
		if (tag === "g") return { t: "choose" };
		if (tag === "c") return { t: "category", values };
		if (tag === "o") return { t: "off" };
		if (tag === "n") return { t: "on" };
		if (tag === "s") return { t: "settings" };
		return undefined;
	},
	render,
	async update(prev, msg, ctx) {
		const guildId = ctx.guild.id;
		// Turn back on is for the press right after Turn off
		const { turnedOff, ...state } = prev;
		switch (msg.t) {
			case "settings":
				return { response: await openSettings(ctx) };
			case "off":
				await clearDefault(guildId);
				return {
					state: {
						categories: [],
						...(state.tried && { tried: state.tried }),
						...(state.game && state.defaultId
							? {
									turnedOff: {
										gameId: state.game.id,
										categoryId: state.defaultId,
									},
								}
							: {}),
					},
				};
			case "on":
				if (!turnedOff) return { state };
				await saveDefault(
					guildId,
					turnedOff.gameId,
					turnedOff.categoryId,
				);
				return { state: await loadState(guildId) };
			case "category": {
				const id = msg.values[0];
				if (!state.game || !state.categories.some((c) => c.id === id))
					return {};
				await saveDefault(guildId, state.game.id, id!); // checked above
				return { state: { ...state, defaultId: id } };
			}
			case "choose": {
				if (!ctx.input?.fields.has("game"))
					return { modal: form(ctx.t, state.tried?.typed) };
				return await chooseGame(ctx, state, ctx.input.text("game"));
			}
		}
	},
});

/**
 * The form's answer: the game typed becomes the server's, with its first full-game
 * category, or, when it can't be used, is kept on the page (and in the form) with why.
 */
async function chooseGame(
	ctx: GuildCtx,
	state: State,
	typed: string,
): Promise<Update<State, Msg>> {
	// shown on the page, with why: the answer is the page itself
	const keep = (problem: Tried): Update<State, Msg> => ({
		state: { ...state, tried: { typed, problem } },
	});
	const abbreviation = abbreviationOf(typed);
	if (!abbreviation) return keep("notAGame");
	const games = await api.gamesByAbbreviation(abbreviation);
	const game = games[0];
	if (!game) return keep("noSuchGame");
	const categories = api.fullGame(game.categories.data);
	// the first full-game category is the default until another is picked
	const first = categories[0];
	if (!first) return keep("noFullGame");
	await saveDefault(ctx.guild.id, game.id, first.id);
	return {
		state: {
			game: {
				id: game.id,
				name: game.names.international,
				url: game.weblink,
			},
			categories: categories.map((c) => ({ id: c.id, name: c.name })),
			defaultId: first.id,
		},
	};
}

/**
 * The settings panel. Discord shows a slash command to whoever may use it, for the whole
 * command and its subcommands alike, so it isn't under /speedrun (for everyone): it's
 * /speedrun-setup, for Manage Server. Its text form is `speedrun setup`, or `speedrun` alone.
 */
export const speedrunCommand: Command = command({
	name: "speedrun setup",
	text: { aliases: ["speedrun"] },
	slash: { name: "speedrun-setup" },
	docs: {
		path: "/help/speedrun/setup",
		description: (t) => t.speedrun.panel.description,
		extendedDescription: (t) => t.speedrun.panel.extendedDescription,
		examples: [],
	},
	args: {},
	requires,
	async run(ctx) {
		return speedrunPanel.create(ctx, await loadState(ctx.guild.id), {
			visibility: "private",
		});
	},
});

/** /settings: the page, in place of the pressed message. */
async function speedrunPage(ctx: GuildCtx): Promise<Response> {
	return speedrunPanel.swapIn(ctx, await loadState(ctx.guild.id));
}

async function speedrunSummary(ctx: GuildCtx): Promise<Plain> {
	return (await loadDefault(ctx.guild.id))
		? ctx.t.speedrun.panel.on
		: ctx.t.speedrun.panel.off;
}

/** Its part of /settings. */
export const speedrunArea: SettingsArea = {
	id: "speedrun",
	tag: "s",
	icon: "🏁",
	name: (t) => t.speedrun.panel.name,
	order: 85,
	open: speedrunPage,
	summary: speedrunSummary,
};
