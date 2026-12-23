// /play: every game behind one slash command (`ip!play` is the fake music player, so the
// text form is each game's own command). `/play game:<game> opponent:<member>` answers with
// the game, in the channel for everyone (Discord shows who used /play): for a two-player
// game, a lobby anyone can join, or one challenging the member named (naming yourself
// starts a game against yourself). `/play` alone opens a picker only you see: a menu of
// the games, who to play against, and Start, which posts the game in the channel.
// Apps → Challenge to a game on a member opens the picker with them as the opponent, and
// only the two-player games.
//
// The games' own text commands (`ip!tictactoe`, commands.ts) start them the same way.

import { OTHER_KINDS, type GameName } from "./shared/kinds";
import {
	arg,
	button,
	command,
	container,
	denial,
	funOn,
	element,
	fail,
	layout,
	noAnswer,
	row,
	select,
	textBlock,
	userSelect,
	type Command,
	type Ctx,
	type Element,
	type Localized,
	type Plain,
	type Response,
	type UserCommand,
	mention,
	userCommand,
	emoji,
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
import {
	infiniteTicTacToe,
	infiniteTicTacToeLobby,
} from "./infinite-tic-tac-toe/game";
import { nullProto, keysOf } from "../../../lib/safekeys";
import { countStarted } from "./game-metrics";
import { randomWord } from "./random-word/game";
import {
	rockPaperScissors,
	rockPaperScissorsLobby,
} from "./rock-paper-scissors/game";
import type { Game } from "./shared/game";
import {
	messageLink,
	openLobby,
	type Lobby,
	type Posted,
} from "./shared/lobby";
import { trivia, type TriviaRounds } from "./trivia/game";
import { ticTacToe, ticTacToeLobby } from "./tic-tac-toe/game";
import { plainOf } from "../../framework";

type Start = { opponent?: string; word?: string };

/** What the games keep while the bot runs: the trivia questions being answered. */
export type GameState = { trivia: TriviaRounds };

/** A game as /play offers it. */
type Entry = {
	name: Localized<Plain>;
	/** the picker's line under its name, at most 100 characters */
	about: Localized<Plain>;
	/** two: a lobby; one: just you; channel: everyone in the channel at once */
	players: "two" | "one" | "channel";
	/** the server's fun setting turns it off (all but rock paper scissors) */
	fun: boolean;
	/**
	 * Starts it: the link to the game when it is posted in the channel, else the answer (on
	 * slash, the game itself).
	 */
	launch(
		ctx: Ctx,
		start: Start,
		state: GameState,
	): Promise<Posted | Response>;
};

/**
 * The game, for everyone in the channel: the answer to /play (Discord shows who used it),
 * else posted (a text command, the picker's Start).
 */
async function posted<S>(
	ctx: Ctx,
	game: Game<S>,
	state: S,
): Promise<Posted | Response> {
	countStarted(game.kind);
	if (ctx.surface === "slash") return await game.create(ctx, state);
	return { posted: messageLink(ctx, (await game.post(ctx, state)).id) };
}

function twoPlayer<S>(
	game: Game<S>,
	lobby: Lobby<S>,
	about: Localized<Plain>,
	opts: Pick<Entry, "fun"> = { fun: true },
): Entry {
	return {
		name: lobby.title,
		about,
		players: "two",
		fun: opts.fun,
		async launch(ctx, { opponent }) {
			const me = ctx.user.id;
			if (opponent !== me) {
				countStarted(game.kind);
				const seat = {
					host: me,
					...(opponent !== undefined && { invited: opponent }),
				};
				return await openLobby(
					ctx,
					game,
					lobby,
					seat,
					ctx.surface === "slash" ? "answer" : "post",
				);
			}
			if (lobby.forTwo)
				return fail(
					ctx.t.games.play.forTwo(plainOf(lobby.title(ctx.t))),
				);
			return await posted(ctx, game, lobby.begin(me, me, ctx));
		},
	};
}

/** Every game /play offers, by its id (its text command's name), in the picker's order. */
const GAMES = {
	tictactoe: twoPlayer(
		ticTacToe,
		ticTacToeLobby,
		(t) => t.games.ticTacToe.about,
	),
	connect4: twoPlayer(
		connectFour,
		connectFourLobby,
		(t) => t.games.connectFour.about,
	),
	checkers: twoPlayer(checkers, checkersLobby, (t) => t.games.checkers.about),
	ultimatetictactoe: twoPlayer(
		ultimateTicTacToe,
		ultimateTicTacToeLobby,
		(t) => t.games.ultimateTicTacToe.about,
	),
	infinitetictactoe: twoPlayer(
		infiniteTicTacToe,
		infiniteTicTacToeLobby,
		(t) => t.games.infiniteTicTacToe.about,
	),
	papersoccer: twoPlayer(
		paperSoccer,
		paperSoccerLobby,
		(t) => t.games.paperSoccer.about,
	),
	circlegame: twoPlayer(
		circleGame,
		circleGameLobby,
		(t) => t.games.circleGame.about,
	),
	battleship: twoPlayer(
		battleship,
		battleshipLobby,
		(t) => t.games.battleship.about,
	),
	rock_paper_scissors: twoPlayer(
		rockPaperScissors,
		rockPaperScissorsLobby,
		(t) => t.games.rockPaperScissors.about,
		{ fun: false },
	),
	trivia: {
		name: (t) => t.games.trivia.title,
		about: (t) => t.games.trivia.about,
		players: "channel",
		fun: true,
		launch: async (ctx, _, { trivia: rounds }) => await trivia(ctx, rounds),
	},
	randomword: {
		name: (t) => t.games.randomWord.title,
		about: (t) => t.games.randomWord.about,
		players: "channel",
		fun: true,
		launch: async (ctx, { word }) => await randomWord(ctx, word),
	},
	goi: {
		name: (t) => t.games.gettingOverIt.title,
		about: (t) => t.games.gettingOverIt.about,
		players: "one",
		fun: true,
		// its pictures are the bot's own emojis, which need no Use External Emojis
		launch: async (ctx) =>
			await posted(ctx, gettingOverIt, createGettingOverIt(ctx.user.id)),
	},
	calculator: {
		name: (t) => t.games.calculator.title,
		about: (t) => t.games.calculator.about,
		players: "one",
		fun: true,
		async launch(ctx) {
			// a text command can't answer privately: its calculator is posted
			if (ctx.surface === "text")
				return await posted(
					ctx,
					calculator,
					createCalculator(ctx.user.id),
				);
			const r = await calculator.create(
				ctx,
				createCalculator(ctx.user.id),
				{ visibility: "private" },
			);
			countStarted(calculator.kind);
			return r;
		},
	},
} satisfies { [id in GameName]: Entry } & { [id: string]: Entry };

/** A game's id: its key in /play's games and its text command's name. */
export type GameId = keyof typeof GAMES;

/** The game with this id, for ids read from a stored picker. */
const entryOf = (id: string): Entry | undefined =>
	Object.hasOwn(GAMES, id) ? GAMES[id as GameId] : undefined;

/** Starts a game, as the commands answer it: the game itself, or (text) nothing more. */
async function startGame(
	ctx: Ctx,
	id: GameId,
	start: Start,
	state: GameState,
): Promise<Response> {
	const entry: Entry = GAMES[id];
	const r = await launchChecked(ctx, entry, start, state);
	return "posted" in r ? noAnswer : r;
}

async function launchChecked(
	ctx: Ctx,
	entry: Entry,
	start: Start,
	state: GameState,
): Promise<Posted | Response> {
	if (entry.fun) {
		const no = await denial(ctx, funOn);
		if (no) return fail(no);
	}
	if (start.opponent !== undefined && entry.players !== "two")
		return fail(
			entry.players === "one"
				? ctx.t.games.play.forOne(entry.name(ctx.t))
				: ctx.t.games.play.forChannel(entry.name(ctx.t)),
		);
	return await entry.launch(ctx, start, state);
}

// ---------------------------------------------------------------- the picker

type State = {
	game?: string;
	opponent?: string;
	/** opened by Challenge to a game: only the two-player games */
	challenge?: true;
	/** the game it started */
	started?: string;
	/** the link to the game it started */
	link?: string;
};
type Msg =
	| { t: "game"; values: string[] }
	| { t: "opponent"; values: string[] }
	| { t: "start" };

const TAG = { game: "g", opponent: "o", start: "s" } as const;

/** The picker, which only its member sees: in their language. */
function renderPicker(s: State, ctx: Ctx) {
	const t = ctx.t;
	if (s.started !== undefined)
		return layout<Msg>([
			container({}, [
				textBlock(
					t.games.play.started(
						entryOf(s.started)?.name(t) ?? s.started,
					),
				),
				...(s.link === undefined
					? []
					: [
							row(
								button({
									label: t.games.play.goToGame,
									url: s.link,
								}),
							),
						]),
			]),
		]);
	const entry = s.game === undefined ? undefined : entryOf(s.game);
	return layout<Msg>([
		container({}, [
			textBlock(
				s.challenge && s.opponent !== undefined
					? t.games.play.challenge(
							mention({ user: s.opponent, ping: false }),
						)
					: t.games.play.picker,
			),
			row<Msg>(
				select<Msg>({
					placeholder: t.games.play.pickGame,
					options: Object.entries(GAMES)
						.filter(([, g]) => !s.challenge || g.players === "two")
						.map(([id, g]) => ({
							label: g.name(t),
							emoji: PICKER_EMOJIS[id as keyof typeof GAMES](),
							value: id,
							description: g.about(t),
							default: id === s.game,
						})),
					on: { t: "game", values: [] },
				}),
			),
			...(entry?.players === "two"
				? [
						row<Msg>(
							userSelect<Msg>({
								placeholder: t.games.play.anyoneCanJoin,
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
			row<Msg>(
				button<Msg>({
					label: t.games.play.start,
					style: "primary",
					disabled: entry === undefined,
					on: { t: "start" },
				}),
			),
		]),
	]);
}

/**
 * Each game's emoji in the picker: the bot's own where a game draws with them, called when
 * drawn (the app emojis' ids are known once the bot is up).
 */
const PICKER_EMOJIS: { readonly [id in keyof typeof GAMES]: () => string } = {
	tictactoe: () => emoji("ttt_x"),
	connect4: () => "🔴",
	checkers: () => emoji("rt"),
	ultimatetictactoe: () => emoji("ttt_o"),
	infinitetictactoe: () => "♾️",
	papersoccer: () => "⚽",
	circlegame: () => "⭕",
	battleship: () => "🚢",
	rock_paper_scissors: () => "✂️",
	trivia: () => "❓",
	randomword: () => "🔤",
	goi: () => emoji("normalcharacter"),
	calculator: () => "🧮",
};

/** Each game's name, by its id: /play's game option. */
function gameNames(): { [id in GameId]: Localized<Plain> } {
	const names = nullProto<{ [id in GameId]: Localized<Plain> }>();
	for (const id of keysOf(GAMES)) names[id] = GAMES[id].name;
	return names;
}

/**
 * /play, its picker, Challenge to a game and the way the games' text commands start a
 * game, around the games' state (`games`), which the games feature creates once per bot
 * process.
 */
export function createPlay(games: GameState): {
	play: Command;
	gamePicker: Element<State, Msg>;
	challenge: UserCommand;
	startGame: (ctx: Ctx, id: GameId) => Promise<Response>;
} {
	const gamePicker = createGamePicker(games);
	return {
		play: createPlayCommand(games, gamePicker),
		gamePicker,
		challenge: userCommand({
			name: "Challenge to a game",
			// the opponent is a member of the server, as on /play
			requires: { guild: true },
			run: async (ctx, user) =>
				user.bot
					? fail(ctx.t.games.play.notBots)
					: await gamePicker.create(
							ctx,
							// yourself: the picker as /play opens it
							user.id === ctx.user.id
								? {}
								: { opponent: user.id, challenge: true },
							{ visibility: "private" },
						),
		}),
		startGame: (ctx, id) => startGame(ctx, id, {}, games),
	};
}

/** /play without a game: a picker of the game and the opponent, and a Start button. */
function createGamePicker(games: GameState): Element<State, Msg> {
	return element<State, Msg>({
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
			return "posted" in r
				? { state: { ...state, started: state.game, link: r.posted } }
				: { response: r };
		},
	});
}

/** /play: starts the game named, or opens the picker. */
function createPlayCommand(
	games: GameState,
	gamePicker: Element<State, Msg>,
): Command {
	return command({
		name: "play_game",
		docs: {
			page: false,
			description: (t) => t.games.play.description,
		},
		args: {
			game: arg.optional(
				arg.oneOf({
					description: (t) => t.games.play.args.game,
					values: gameNames(),
				}),
			),
			opponent: arg.optional(
				arg.user({
					description: (t) => t.games.play.args.opponent,
				}),
			),
			word: arg.optional(
				arg.words({
					description: (t) => t.games.play.args.word,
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
				return fail(ctx.t.games.play.onlyRandomWordTakesWord);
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
}
