// `/speedrun` (or `ip!speedrun`, and the /settings page): the server's speedrun.com game and
// the category /wr shows by default. Choose a game (a form: its page or short name), a menu
// of its categories, Turn off. The old `speedrun set` and `speedrun disable` say where they
// went (commands.ts).

import { openSettings } from "../settings";
import {
	ACCENT,
	areaHeader,
	button,
	code,
	command,
	container,
	element,
	escapeMarkdown,
	fail,
	labelled,
	layout,
	markup,
	modal,
	raw,
	row,
	section,
	select,
	slashMention,
	textBlock,
	textInput,
	type Command,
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
};

type Msg =
	| { t: "choose" }
	| { t: "category"; values: string[] }
	| { t: "off" }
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

function render(state: State, ctx: Ctx) {
	const { game, categories } = state;
	const wr = slashMention("wr");
	return layout<Msg>([
		...areaHeader<Msg>(
			ctx.t,
			speedrunArea,
			{ t: "settings" },
			`Members look up the world record with ${wr.markdown}, and its leaderboard and rules from there. Choose the game from speedrun.com, and the category they see first.`,
		),
		game
			? container<Msg>({ accent: ACCENT.on }, [
					section<Msg>(
						raw(
							`**Game:** [${escapeMarkdown(game.name)}](${game.url})\n-# ${wr.markdown} shows its records.`,
						),
						button({
							label: "Change game",
							on: { t: "choose" },
						}),
					),
					...(categories.length
						? [
								row<Msg>(
									select({
										placeholder: "Default category",
										options: categories
											.slice(0, MAX_SELECT_OPTIONS)
											.map((c) => ({
												label: c.name.slice(
													0,
													MAX_SELECT_OPTION_TEXT,
												),
												value: c.id,
												default:
													c.id === state.defaultId,
											})),
										on: { t: "category", values: [] },
									}),
								),
							]
						: [
								textBlock(
									raw(
										"-# This game has no full-game categories, so there are no records to show.",
									),
								),
							]),
				])
			: container<Msg>({ accent: ACCENT.off }, [
					textBlock(
						raw(
							"-# No game yet, so the speedrun commands are off. Choose one to turn them on.",
						),
					),
				]),
		row<Msg>(
			...(game
				? [
						button<Msg>({
							label: "Turn off",
							style: "danger",
							on: { t: "off" },
						}),
					]
				: [
						button<Msg>({
							label: "Choose a game",
							emoji: "🏁",
							style: "primary",
							on: { t: "choose" },
						}),
					]),
		),
	]);
}

const form = modal<Msg>({
	title: "Choose a speedrun.com game",
	keepDraft: false,
	items: [
		labelled({
			label: "The game's speedrun.com page",
			description: "Its address, or the short name at its end",
			key: "game",
			input: textInput({
				maxLength: 200,
				placeholder: "https://www.speedrun.com/celeste",
			}),
		}),
	],
	on: { t: "choose" },
});

export const speedrunPanel = element<State, Msg, InServer>({
	kind: "SPEEDRUN",
	home: (ctx) => loadState(ctx.guild.id),
	openedBy: { slash: "speedrun", text: "speedrun" },
	requires,
	// "c" for the category menu, "g" for Choose a game (a form's fields come after its tag)
	encode: (msg) => [msg.t === "choose" ? "g" : msg.t[0]!],
	decode([tag, ...values]) {
		if (tag === "g") return { t: "choose" };
		if (tag === "c") return { t: "category", values };
		if (tag === "o") return { t: "off" };
		if (tag === "s") return { t: "settings" };
		return undefined;
	},
	render,
	async update(state, msg, ctx) {
		const guildId = ctx.guild.id;
		switch (msg.t) {
			case "settings":
				return { response: await openSettings(ctx) };
			case "off":
				await clearDefault(guildId);
				return { state: { categories: [] } };
			case "category": {
				const id = msg.values[0];
				if (!state.game || !state.categories.some((c) => c.id === id))
					return {};
				await saveDefault(guildId, state.game.id, id!); // checked above
				return { state: { ...state, defaultId: id } };
			}
			case "choose": {
				if (!ctx.input?.fields.has("game")) return { modal: form };
				const typed = ctx.input.text("game");
				const abbreviation = abbreviationOf(typed);
				if (!abbreviation)
					return {
						response: fail(
							"Give the game's speedrun.com page, like https://www.speedrun.com/celeste, or its short name, like celeste.",
						),
					};
				const games = await api.gamesByAbbreviation(abbreviation);
				const game = games[0];
				if (!game)
					return {
						response: fail(
							markup`speedrun.com has no game called ${code(abbreviation)}. Check the address: the short name is the part after speedrun.com/.`,
						),
					};
				const categories = api.fullGame(game.categories.data);
				// the first full-game category is the default until another is picked
				const first = categories[0];
				if (first) await saveDefault(guildId, game.id, first.id);
				else await clearDefault(guildId);
				return {
					state: first
						? {
								game: {
									id: game.id,
									name: game.names.international,
									url: game.weblink,
								},
								categories: categories.map((c) => ({
									id: c.id,
									name: c.name,
								})),
								defaultId: first.id,
							}
						: { categories: [] },
					...(!first && {
						response: fail(
							"That game has no full-game categories, so there are no records to show. Choose another game.",
						),
					}),
				};
			}
		}
	},
});

export const speedrunCommand: Command = command({
	name: "speedrun",
	docs: {
		path: "/help/speedrun/setup",
		description:
			"Choose the speedrun.com game for /wr and its default category, or turn the speedrun commands off.",
		extendedDescription:
			"It's also in {Command|settings}. You need Manage Server.",
		examples: [],
		noExamples: "The page is interactive.",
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

async function speedrunSummary(ctx: GuildCtx): Promise<string> {
	return (await loadDefault(ctx.guild.id)) ? "On" : "Off";
}

/** Its part of /settings. */
export const speedrunArea: SettingsArea = {
	id: "speedrun",
	tag: "s",
	icon: "🏁",
	name: "Speedrun",
	about: "Show records from one speedrun.com game with /wr.",
	order: 85,
	open: speedrunPage,
	summary: speedrunSummary,
};
