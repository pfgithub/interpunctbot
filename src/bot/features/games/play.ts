// /play: every game behind one slash command (`ip!play` is the fake music player, so the
// text form is each game's own command). `/play game:<game> opponent:<member>` posts the
// game in the channel: for a two-player game, a lobby anyone can join, or one challenging
// the member named (naming yourself starts a game against yourself). `/play` alone opens a
// picker only you see: a menu of the games, who to play against, and Start.
//
// The games' own text commands (`ip!tictactoe`, commands.ts) start them the same way.

import { OTHER_KINDS } from "./shared/kinds";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	arg,
	button,
	command,
	container,
	denial,
	element,
	docsUrl,
	fail,
	layout,
	md,
	none,
	raw,
	reply,
	row,
	select,
	textBlock,
	userSelect,
	type Command,
	type Ctx,
	type Element,
	type Response,
} from "../../framework";
import { battleship, battleshipLobby } from "./battleship/game";
import { checkers, checkersLobby } from "./checkers/game";
import { connectFour, connectFourLobby } from "./connect-four/game";
import { paperSoccer, paperSoccerLobby } from "./paper-soccer/game";
import {
	ultimateTicTacToe,
	ultimateTicTacToeLobby,
} from "./ultimate-tic-tac-toe/game";
import { calculator, createCalculator } from "./calculator/game";
import { circleGame, circleGameLobby } from "./circle-game/game";
import { gettingOverIt, createGettingOverIt } from "./getting-over-it/game";
import { gettingOverItCommand } from "./getting-over-it/command";
import {
	infiniteTicTacToe,
	infiniteTicTacToeLobby,
} from "./infinite-tic-tac-toe/game";
import { nullProto } from "../../../lib/safekeys";
import { countStarted } from "./game-metrics";
import { randomWord, type Trophies } from "./random-word/game";
import {
	rockPaperScissors,
	rockPaperScissorsLobby,
} from "./rock-paper-scissors/game";
import type { Game } from "./shared/game";
import type { Lobby } from "./shared/lobby";
import { trivia } from "./trivia/game";
import { ticTacToe, ticTacToeLobby } from "./tic-tac-toe/game";

type Start = { opponent?: string; word?: string };

/** What the games keep while the bot runs: random word's trophies. */
export type GameState = { trophies: Trophies };

/** A game as /play offers it. */
type Entry = {
	name: string;
	/** the picker's line under its name, at most 100 characters */
	about: string;
	/** two: a lobby; one: just you; channel: everyone in the channel at once */
	players: "two" | "one" | "channel";
	/** the server's fun setting turns it off (all but rock paper scissors) */
	fun: boolean;
	/** Starts it: "posted" when the game is in the channel, else the answer. */
	launch(
		ctx: Ctx,
		start: Start,
		state: GameState,
	): Promise<"posted" | Response>;
};

async function posted<S>(ctx: Ctx, game: Game<S>, state: S) {
	await game.post(ctx, state);
	countStarted(game.kind);
	return "posted" as const;
}

function twoPlayer<S>(
	game: Game<S>,
	lobby: Lobby<S>,
	about: string,
	opts: Pick<Entry, "fun"> = { fun: true },
): Entry {
	return {
		name: lobby.title,
		about,
		players: "two",
		fun: opts.fun,
		async launch(ctx, { opponent }) {
			const me = ctx.user.id;
			if (opponent !== me)
				return await posted(
					ctx,
					game,
					lobby.open({
						host: me,
						...(opponent !== undefined && { invited: opponent }),
					}),
				);
			if (lobby.forTwo)
				return fail(
					`${lobby.title} is for two: pick someone else, or leave opponent out so anyone can join.`,
				);
			return await posted(ctx, game, lobby.begin(me, me, ctx));
		},
	};
}

/**
 * The refusal when the bot lacks `perm` in the channel (only in a server, where the bot's
 * permissions are known); `what` names it, `page` is the game's help page.
 */
function missingPermission(
	ctx: Ctx,
	perm: bigint,
	what: string,
	page: { game: string; path: string },
): Response | undefined {
	const perms = ctx.guild
		? ctx.guilds.botPermissionsFor(ctx.channelId)
		: undefined;
	if (perms === undefined || (perms & perm) !== 0n) return undefined;
	return fail(
		raw(
			`I need permission to \`${what}\` here to play ${page.game}\n> ${docsUrl(page.path)}`,
		),
	);
}

/** Every game /play offers, by its id (its text command's name), in the picker's order. */
const GAMES = {
	tictactoe: twoPlayer(
		ticTacToe,
		ticTacToeLobby,
		"Three in a row on a 3×3 board.",
	),
	connect4: twoPlayer(
		connectFour,
		connectFourLobby,
		"Drop pieces, get four in a row.",
	),
	checkers: twoPlayer(
		checkers,
		checkersLobby,
		"Capture all the other pieces.",
	),
	ultimatetictactoe: twoPlayer(
		ultimateTicTacToe,
		ultimateTicTacToeLobby,
		"Nine boards of tic tac toe inside one.",
	),
	infinitetictactoe: twoPlayer(
		infiniteTicTacToe,
		infiniteTicTacToeLobby,
		"Tic tac toe on a board without edges.",
	),
	papersoccer: twoPlayer(
		paperSoccer,
		paperSoccerLobby,
		"Move the ball one line at a time to your end.",
	),
	circlegame: twoPlayer(
		circleGame,
		circleGameLobby,
		"Take circles in turn; take the last one to win.",
	),
	battleship: twoPlayer(
		battleship,
		battleshipLobby,
		"Hide your ships and sink theirs.",
	),
	rock_paper_scissors: twoPlayer(
		rockPaperScissors,
		rockPaperScissorsLobby,
		"Both pick at once; the picks show when both are in.",
		{ fun: false },
	),
	trivia: {
		name: "Trivia",
		about: "A question for the whole channel; answer with a reaction.",
		players: "channel",
		fun: true,
		launch: async (ctx) => await trivia(ctx),
	},
	randomword: {
		name: "Random Word",
		about: "The first to type the word wins a trophy.",
		players: "channel",
		fun: true,
		launch: async (ctx, { word }, { trophies }) =>
			await randomWord(ctx, word, trophies),
	},
	goi: {
		name: "Getting Over It",
		about: "Climb a mountain on your own, one random step at a time.",
		players: "one",
		fun: true,
		launch: async (ctx) =>
			missingPermission(ctx, P.UseExternalEmojis, "use external emojis", {
				game: "goi",
				path: gettingOverItCommand.docs.path,
			}) ??
			(await posted(
				ctx,
				gettingOverIt,
				createGettingOverIt(ctx.user.id),
			)),
	},
	calculator: {
		name: "Calculator",
		about: "A calculator with buttons, just for you.",
		players: "one",
		fun: true,
		launch: async (ctx) =>
			await posted(ctx, calculator, createCalculator(ctx.user.id)),
	},
} satisfies { [id: string]: Entry };

/** A game's id: its key in /play's games and its text command's name. */
export type GameId = keyof typeof GAMES;

/** The game with this id, for ids read from a stored picker. */
const entryOf = (id: string): Entry | undefined =>
	Object.hasOwn(GAMES, id) ? GAMES[id as GameId] : undefined;

/** Starts a game, as the commands answer it: a ✓ only you see on slash (the game is in the channel). */
async function startGame(
	ctx: Ctx,
	id: GameId,
	start: Start,
	state: GameState,
): Promise<Response> {
	const entry: Entry = GAMES[id];
	const r = await launchChecked(ctx, entry, start, state);
	if (r !== "posted") return r;
	return ctx.surface === "text"
		? none
		: reply("✓", { visibility: "private" });
}

async function launchChecked(
	ctx: Ctx,
	entry: Entry,
	start: Start,
	state: GameState,
): Promise<"posted" | Response> {
	if (entry.fun) {
		const no = await denial(ctx, { fun: true });
		if (no) return fail(no);
	}
	if (start.opponent !== undefined && entry.players !== "two")
		return fail(
			entry.players === "one"
				? `${entry.name} is for one player, so leave opponent out.`
				: `${entry.name} is for everyone in the channel, so leave opponent out.`,
		);
	return await entry.launch(ctx, start, state);
}

// ---------------------------------------------------------------- the picker

type PickerState = {
	game?: string;
	opponent?: string;
	/** the game it started */
	started?: string;
};
type PickerMsg =
	| { t: "game"; values: string[] }
	| { t: "opponent"; values: string[] }
	| { t: "start" };

const TAG = { game: "g", opponent: "o", start: "s" } as const;

function renderPicker(s: PickerState) {
	const title = "### Play a game";
	if (s.started !== undefined)
		return layout<PickerMsg>([
			container({}, [
				textBlock(
					md`${raw(title)}\nStarted ${entryOf(s.started)?.name ?? s.started} in this channel.`,
				),
			]),
		]);
	const entry = s.game === undefined ? undefined : entryOf(s.game);
	return layout<PickerMsg>([
		container({}, [
			textBlock(
				raw(
					`${title}\nPick a game. For a two-player game, pick who to play against, or leave that empty so anyone can join.`,
				),
			),
			row<PickerMsg>(
				select<PickerMsg>({
					placeholder: "Pick a game",
					options: Object.entries(GAMES).map(([id, g]) => ({
						label: g.name,
						value: id,
						description: g.about,
						default: id === s.game,
					})),
					on: { t: "game", values: [] },
				}),
			),
			...(entry?.players === "two"
				? [
						row<PickerMsg>(
							userSelect<PickerMsg>({
								placeholder: "Anyone can join",
								min: 0,
								max: 1,
								defaults:
									s.opponent === undefined
										? []
										: [s.opponent],
								on: { t: "opponent", values: [] },
							}),
						),
					]
				: []),
			row<PickerMsg>(
				button<PickerMsg>({
					label: "Start",
					style: "primary",
					disabled: entry === undefined,
					on: { t: "start" },
				}),
			),
		]),
	]);
}

/** Each game's name, by its id: /play's game option. */
function gameNames(): { [id in GameId]: string } {
	const names = nullProto<{ [id in GameId]: string }>();
	for (const id of Object.keys(GAMES) as GameId[]) names[id] = GAMES[id].name;
	return names;
}

/**
 * /play, its picker and the way the games' text commands start a game, around the games'
 * state (`games`), which the games feature creates once per bot process.
 */
export function createPlay(games: GameState): {
	play: Command;
	gamePicker: Element<PickerState, PickerMsg>;
	startGame: (ctx: Ctx, id: GameId) => Promise<Response>;
} {
	const gamePicker: Element<PickerState, PickerMsg> = element<
		PickerState,
		PickerMsg
	>({
		kind: OTHER_KINDS.picker,
		openedBy: { slash: "play" },
		encode: (msg) => [TAG[msg.t]],
		decode([tag, ...values]) {
			if (tag === TAG.game) return { t: "game", values };
			if (tag === TAG.opponent) return { t: "opponent", values };
			if (tag === TAG.start) return { t: "start" };
			return undefined;
		},
		render: renderPicker,
		async update(state, msg, ctx) {
			if (msg.t === "game") {
				const game = msg.values[0];
				return game !== undefined && entryOf(game)
					? { state: { ...state, game } }
					: {};
			}
			if (msg.t === "opponent") {
				const { opponent: _, ...rest } = state;
				const opponent = msg.values[0];
				return {
					state:
						opponent === undefined ? rest : { ...rest, opponent },
				};
			}
			const entry =
				state.game === undefined ? undefined : entryOf(state.game);
			if (!entry) return {};
			const r = await launchChecked(
				ctx,
				entry,
				{
					...(entry.players === "two" &&
						state.opponent !== undefined && {
							opponent: state.opponent,
						}),
				},
				games,
			);
			return r === "posted"
				? { state: { ...state, started: state.game } }
				: { response: r };
		},
	});

	const play: Command = command({
		name: "play_game",
		docs: {
			page: false,
			description:
				"Start a game in this channel: pick the game and who to play against.",
		},
		args: {
			game: arg.optional(
				arg.oneOf({
					description: "The game to play",
					values: gameNames(),
				}),
			),
			opponent: arg.optional(
				arg.user({
					description:
						"Who to play against; leave it out so anyone can join",
				}),
			),
			word: arg.optional(
				arg.words({
					description:
						"Random word only: your own word instead of a random one, for 5 trophies",
				}),
			),
		},
		// the opponent is a member of the server
		requires: { guild: true },
		text: false,
		slash: { name: "play" },
		run: async (ctx, { game, opponent, word }) => {
			if (game === undefined)
				return await gamePicker.create(
					ctx,
					{},
					{ visibility: "private" },
				);
			if (word !== undefined && game !== "randomword")
				return fail("Only the random word game takes a word.");
			return await startGame(
				ctx,
				game,
				{
					...(opponent !== undefined && { opponent: opponent.id }),
					...(word !== undefined && { word }),
				},
				games,
			);
		},
	});

	return {
		play,
		gamePicker,
		startGame: (ctx, id) => startGame(ctx, id, {}, games),
	};
}
