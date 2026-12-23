// The games feature's text in English (plans/framework.md, "Text and locales").

import {
	defineCatalog,
	joinPlain,
	md,
	plain,
	pluralsOf,
	type Plain,
} from "../../framework/i18n";
import { Text } from "../../framework/markup";

const plural = pluralsOf("en");

/** A trophy count: a 🏆 each up to ten, then 🏆 and the number, grouped ("🏆 1,234"). */
const trophyCount = (n: number) =>
	n <= 10 ? "🏆".repeat(n) : `🏆 ${n.toLocaleString("en-US")}`;

/**
 * A number of seconds with one decimal, as markdown: a plain value would be escaped where
 * it starts a line ("1\.5").
 */
const seconds = (ms: number) => new Text((ms / 1000).toFixed(1));

export const en = defineCatalog({
	/** the games' guide page, /help/games (docs text) */
	guide: {
		title: "Games",
		summary:
			"Games members play in a channel with buttons, alone or against each other",
		short: `## Games

{Interpunct} has games your members play right in a channel. Most are for two players: one member starts a game, and someone else joins it.

### How to play
1. Use {Slash|play}. Pick a game, and who to play against if you want someone in particular, then press Start.
2. {Interpunct} posts the game in the channel with Join and Cancel buttons. If you picked someone, only they can join, and they get a ping.
3. Take turns pressing the buttons on the board. The game says whose turn it is, and in small print what a press does. Only the player whose turn it is can move, but either player can give up at any time from the ⋯ menu.
4. When the game is over, it says who won and why. Either player can press Rematch to challenge the other again.

Every lobby and board has the game's rules at the bottom. Press Rules to open them. Only you see them open.

To challenge someone straight from the member list or a message of theirs, right-click their name (on a phone, hold it), then Apps → **Challenge to a game**: the same picker, with them as the opponent.

Before anyone joins, the member who started the game (or the member they picked) can press Cancel. A game that was canceled, or that nobody joined in time, has Post again to start it over. To try a game alone, pick yourself as the opponent.

A game keeps working for 90 days after its last button press. After that, its buttons say they stopped working.

### The games and their text commands
Two players: {Command|tictactoe}, {Command|connect4}, {Command|checkers}, {Command|ultimatetictactoe}, {Command|infinitetictactoe}, {Command|papersoccer}, {Command|circlegame}, {Command|battleship}, {Command|rock_paper_scissors}
The whole channel: {Command|trivia}, {Command|randomword}
Alone: {Command|goi}, {Command|calculator}

### Turning games off
Games are on by default. Fun commands and games in {Command|settings} → General turns them off for the whole server.

### Common problems
- A button only redraws the game: the game had moved on since its buttons were drawn. Check the game, then press again.
- "These buttons stopped working because nobody used them for 90 days." or "This message is out of date" → Start a new game.
- "It's @member's turn." → Wait for the other player to move.
- "Only @member and @member can play this game." → The game is theirs. Start your own with {Slash|play}.
- "… challenged …, so only they can join." → The game is for someone else. Start your own with {Slash|play}.
- "Fun commands and games are turned off on this server." → Ask an admin to turn games on in {Command|settings} → General.`,
		more: `### Two-player games
{CmdSummary|tictactoe}
{CmdSummary|connect4}
{CmdSummary|checkers}
{CmdSummary|ultimatetictactoe}
{CmdSummary|infinitetictactoe}
{CmdSummary|papersoccer}
{CmdSummary|circlegame}
{CmdSummary|battleship}
{CmdSummary|rock_paper_scissors}

### Games for the whole channel
{CmdSummary|trivia}
{CmdSummary|randomword}

### Single-player
{CmdSummary|goi}
{CmdSummary|calculator}`,
	},
	/** /play and its picker */
	play: {
		description:
			"Start a game in this channel: pick the game and who to play against.",
		args: {
			game: "The game to play",
			opponent: "Who to play against, or leave it out so anyone can join",
			word: "Random word only: your own word instead of a random one, for 5 trophies",
		},
		/** a two-player game you can't play against yourself, with you as the opponent */
		forTwo: (game: Plain | string) =>
			plain`${game} is for two. Pick someone else, or leave opponent out so anyone can join.`,
		/** an opponent for a game played alone */
		forOne: (game: Plain | string) =>
			plain`${game} is for one player, so leave opponent out.`,
		/** an opponent for a game the whole channel plays */
		forChannel: (game: Plain | string) =>
			plain`${game} is for everyone in the channel, so leave opponent out.`,
		onlyRandomWordTakesWord: "Only the random word game takes a word.",
		// prettier-ignore
		picker: md`### Play a game\nPick a game. For a two-player game, pick who to play against, or leave that empty so anyone can join.`,
		/** the picker once its game is posted */
		started: (game: Plain | string) =>
			md`### Play a game\nStarted ${game} in this channel.`,
		/** the link to the game the picker started */
		goToGame: "Go to the game",
		/** the picker opened by Challenge to a game (right-click a member, Apps) */
		challenge: (opponent: Text) =>
			md`### Challenge ${opponent}\nPick a game, then Start to post it in this channel.`,
		// prettier-ignore
		notBots: md`Bots can't play games. Challenge a member instead.`,
		pickGame: "Pick a game",
		anyoneCanJoin: "Anyone can join",
		start: "Start",
	},
	/** the games' buttons posted before the games were elements (old-buttons.ts) */
	oldButtons: {
		restarted: (play: Text) =>
			md`This game ended when inter·punct restarted. To start a new one, use ${play}.`,
	},
	/** what every game shares: its buttons, its message and its answers */
	shared: {
		/** the label of the part with a game's rules */
		rules: "Rules",
		/** in the board's ⋯ menu */
		giveUp: "Give up",
		rematch: "Rematch",
		/** the link to the rematch, once it is posted */
		goToRematch: "Go to the rematch",
		/** a game's name above its message */
		heading: (title: Plain) => md`### ${title}`,
		/** a line in small print */
		small: (text: string | Text | Plain) => md`-# ${text}`,
		/** a rematch posted before games kept its link */
		// prettier-ignore
		rematchPosted: md`-# A rematch was posted below.`,
		/** when the last move was made, as Discord's "2 hours ago" */
		lastMove: (at: Text) => md`-# Last move ${at}`,
		// prettier-ignore
		over: md`This game is over.`,
	},
	/** the Give Up confirmation, which only its presser sees (shared/forfeit.ts) */
	forfeit: {
		// prettier-ignore
		question: md`**Give up this game?** The other player wins.`,
		giveUp: "Give up",
		/** `since`: Discord's "a day ago" */
		claimable: (player: Text, since: Text) =>
			md`${player} hasn't moved since ${since}, so you can claim the win.`,
		claim: "Claim the win",
		// prettier-ignore
		gaveUp: md`You gave up.`,
		// prettier-ignore
		claimed: md`You claimed the win.`,
		cantClaim: "The other player moved since, so the game goes on.",
		noGame: "This game no longer exists.",
		changed: "The game changed while you pressed. Try again.",
	},
	/** how every two-player game starts: its lobby */
	lobby: {
		join: "Join",
		cancel: "Cancel",
		/** the lobby's message: the game's name and who is in it */
		view: (title: Plain, who: Text) => md`### ${title}\n${who}`,
		wantsToPlay: (host: Text) =>
			md`${host} wants to play. Anyone can join.`,
		challenges: (host: Text, invited: Text) =>
			md`${host} challenges ${invited}.`,
		/** when the lobby closes if nobody joins, as Discord's "in 15 minutes" */
		closes: (at: Text) => md`-# Closes ${at} if nobody joins.`,
		canceled: (title: Plain | string) => md`### ${title}\nCanceled.`,
		/** a lobby nobody joined in time */
		expired: (title: Plain | string) =>
			md`### ${title}\nNobody joined in time.`,
		/** a Join pressed after the lobby closed */
		tooLate: (play: Text) =>
			md`Nobody joined in time, so this game closed. To start a game of your own, use ${play}.`,
		canceledBy: (title: Plain | string, by: Text) =>
			md`### ${title}\nCanceled by ${by}.`,
		/** on a closed lobby: a new one, which anyone can join */
		postAgain: "Post again",
		/** the link to the lobby Post again opened */
		goToNew: "Go to the new game",
		onlyHostCancels: (host: Text) => md`Only ${host} can cancel.`,
		onlyEitherCancels: (host: Text, invited: Text) =>
			md`Only ${host} or ${invited} can cancel.`,
		waitFor: (invited: Text) => md`Wait for ${invited} to join.`,
		onlyInvitedJoins: (host: Text, invited: Text) =>
			md`${host} challenged ${invited}, so only they can join.`,
		/** the host's Join on a game you can't play against yourself */
		forTwo: (title: string) =>
			md`Wait for someone else to join. ${title} is for two players.`,
		alreadyIn: "You are already in the game.",
		playAgainstYourself: "Play against yourself",
		// the answers to someone who isn't playing
		onlyPlayersPlay: (players: Text, play: Text) =>
			md`Only ${players} can play this game. To start a game of your own, use ${play}.`,
		onlyPlayersRematch: (players: Text, play: Text) =>
			md`Only ${players} can start a rematch. To start a game of your own, use ${play}.`,
		/** the two players, in the answers above */
		both: (a: Text, b: Text) => md`${a} and ${b}`,
		notYourTurn: (turn: Text) =>
			md`It's ${turn}'s turn. Wait for them to move.`,
		/** `at`: when you can claim the win if they still haven't moved, as Discord's "in 3 hours" */
		notYourTurnUntil: (turn: Text, at: Text) =>
			md`It's ${turn}'s turn. Wait for them to move. If they haven't moved ${at}, you can claim the win.`,
	},
	/** whose turn it is, who plays what, and how a game ended */
	result: {
		turn: (player: Text) => md`It's ${player}'s turn.`,
		turnWithMark: (player: Text, mark: Text) =>
			md`It's ${player}'s turn (${mark}).`,
		wonBecause: (winner: Text, reason: string | Text | Plain) =>
			md`🏆 ${winner} won: ${reason}.`,
		tieBecause: (reason: string | Text | Plain) =>
			md`It's a tie: ${reason}.`,
		/** a result with no reason to say */
		won: (winner: Text) => md`🏆 ${winner} won.`,
		tie: md`It's a tie.`,
		/** why a game ended: the other player gave up */
		gaveUp: (loser: Text) => md`${loser} gave up`,
		/** why a game ended: the other player didn't move for a day */
		stoppedPlaying: (loser: Text) => md`${loser} stopped playing`,
		/** why paper soccer ended: the other player got the ball stuck */
		ballStuck: (loser: Text) => md`${loser} got the ball stuck`,
		/** why a game ended, after the colon of the result */
		reasons: {
			threeInARow: "three in a row",
			allSpacesFilled: "all spaces filled",
			tookLastCircle: "took the last circle",
			fourInARow: "four in a row",
			boardFull: "the board is full",
			capturedEveryPiece: "captured every piece",
			threeBoardsInARow: "three boards in a row",
			noBoardLeft: "no board left to win",
			noMovesLeft: "no moves left",
			sankEveryShip: "sank every ship",
			scoredGoal: "scored a goal",
			otherGaveUp: "other player gave up",
			otherStoppedPlaying: "other player stopped playing",
			otherGotTrapped: "other player got trapped",
		},
		/** the players under the board */
		versus: (a: Text, b: Text) => md`${a} vs ${b}`,
		/** a player with their mark */
		marked: (mark: Text, player: Text) => md`${mark} ${player}`,
	},
	ticTacToe: {
		title: "Tic Tac Toe",
		goal: "Get three in a row.",
		about: "Three in a row on a 3×3 board.",
		hint: "Press an empty square to put your mark there.",
		// prettier-ignore
		rules: md`- Take turns putting your mark on an empty square.\n- Three of your marks in a row (across, down or diagonally) win.\n- A full board with no three in a row is a tie.`,
		taken: "That square is taken.",
		docs: {
			description:
				"Start a game of tic tac toe against another member. Get three in a row (across, down or diagonally) to win. A full board with no three in a row is a tie. The text command also answers to ttt and tic tac toe.",
			examples: ["tictactoe"],
		},
	},
	connectFour: {
		title: "Connect 4",
		goal: "Get four in a row, in any direction.",
		about: "Drop pieces, get four in a row.",
		hint: "Press a column's number to drop your piece into it.",
		// prettier-ignore
		rules: md`- Take turns dropping a piece into a column. It falls to the lowest empty space.\n- Four of your pieces in a row (across, down or diagonally) win.\n- A full board with no four in a row is a tie.`,
		docs: {
			description:
				"Start a game of connect 4 against another member. Press a column number to drop your piece. Get 4 in a row in any direction, including diagonally, to win.",
			examples: ["connect4"],
		},
	},
	checkers: {
		title: "Checkers",
		goal: "Capture all your opponent's pieces.",
		about: "Capture all the other pieces.",
		hintJump: "Press an arrow to jump again with the same piece.",
		hintMoveAny:
			"Press an arrow to move the piece, or another number to pick another piece.",
		hintPick:
			"Press a piece's number to pick it, then an arrow to move it.",
		// prettier-ignore
		rules: md`- Pieces move one square diagonally forward, onto an empty square.\n- Jump over the other player's piece onto the empty square behind it to capture it. A piece that can jump has to, and it keeps jumping while it can.\n- A piece that reaches the far side becomes a king, which also moves backward.\n- Capture every piece of the other player to win.`,
		docs: {
			description:
				"Start a game of checkers against another member. Capture all your opponent's pieces to win. On your turn, press the number of the piece to move, then an arrow for the direction. The rules are at the bottom of the game.",
		},
	},
	ultimateTicTacToe: {
		title: "Ultimate Tic Tac Toe",
		goal: "Win three small boards in a row.",
		about: "Nine boards of tic tac toe inside one.",
		hintPickBoard: "Press a board's number to pick the board to play in.",
		hintPickSquare:
			"Press a square's number to play in the board outlined in yellow.",
		hintPickSquareOrBack:
			"Press a square's number to play in the board outlined in yellow. Other board picks another one.",
		otherBoard: "Other board",
		// prettier-ignore
		rules: md`- On your turn, pick the board to play in (when you have a choice), then a square on it.\n- Three in a row on a small board wins that board.\n- Three won boards in a row (across, down or diagonally) win the game.\n- The square you play on decides which board the other player plays in next.`,
		docs: {
			description:
				"Start a game of ultimate tic tac toe: nine small boards inside one big one. On your turn, pick a board (if you have a choice), then a square on it. Three in a row on a small board wins that board, and three won boards in a row win the game. The square you play on decides which board your opponent plays on next. The text command also answers to uttt and ultimate tic tac toe. [Full rules with pictures](https://mathwithbaddrawings.com/2013/06/16/ultimate-tic-tac-toe/)",
		},
	},
	infiniteTicTacToe: {
		title: "Infinite Tic Tac Toe",
		goal: "Get three in a row on a board without edges.",
		about: "Tic tac toe on a board without edges.",
		hint: "Press an empty square in the middle to put your mark there. Your mark becomes the middle of the next move.",
		// prettier-ignore
		rules: md`- Take turns putting your mark in the 3×3 area in the middle.\n- The square you play on becomes the middle of the next move, so the board never runs out.\n- Three of your marks in a row win.\n- A middle with no empty square left is a tie.`,
		cantPlayThere: "You can't play on that tile.",
		docs: {
			description:
				"Start a game of tic tac toe on an endless board against another member. Get three in a row to win. You can only play in the 3×3 area around the last move, and the square you play on becomes the center for the next turn. The text command also answers to ittt.",
			examples: ["infinitetictactoe"],
		},
	},
	paperSoccer: {
		title: "Paper Soccer",
		goal: "Move the ball one step at a time and get it to your end.",
		about: "Move the ball one line at a time to your end.",
		hint: "Press an arrow to move the ball along a new line. A point that has a line already gives you another move.",
		// prettier-ignore
		rules: md`- Take turns moving the ball one step, along a line that isn't drawn yet.\n- Landing on a point that already has a line gives you another move.\n- ⬆️ wins by getting the ball to the top end, ⬇️ to the bottom end. The arrows beside the players' names say who is which.\n- If you get the ball stuck, the other player wins.`,
		docs: {
			description:
				"Start a game of paper soccer against another member. Move the ball one step at a time with the arrow buttons. One player wins by reaching the top of the board, the other the bottom. The arrow beside each player's name says which end they play toward. You can't move along a line that's already drawn. Landing where a line already is gives you another move, and getting the ball stuck loses. The text command also answers to paper football, soccer and football.",
		},
	},
	circleGame: {
		title: "Circle Game",
		goal: "Take circles from one row in turn. Whoever takes the last one wins.",
		about: "Take circles in turn. Whoever takes the last one wins.",
		hint: "Take circles from one row. A button's number is how many it takes.",
		// prettier-ignore
		rules: md`- Take turns taking circles from one row, as many as you like.\n- A button's number is how many circles it takes.\n- Whoever takes the last circle wins.`,
		docs: {
			description:
				"Start a circle game against another member. Take turns removing circles, and whoever takes the last one wins. The board has rows of 1 to 5 circles. On your turn, take circles from one row. The number on a button is how many you take. The text command also answers to circle game.",
			examples: ["circlegame"],
		},
	},
	battleship: {
		title: "Battleship",
		goal: "Sink the other player's ships before they sink yours.",
		about: "Hide your ships and sink theirs.",
		// prettier-ignore
		rules: md`- Each player places five ships on their own board, which only they see, then presses Ready.\n- Then take turns firing at the other player's board. Pick a letter and a number, then press Fire!\n- Hit every square of a ship to sink it. Sink all five ships to win.`,
		/** the ships of a fleet, by their number */
		ships: {
			1: "Carrier",
			2: "Battleship",
			3: "Cruiser",
			4: "Submarine",
			5: "Destroyer",
		},
		// the public message
		ready: (player: Text) => md`${player} is ready.`,
		placing: (player: Text) => md`${player} is placing ships.`,
		shipsLeft: (a: Text, aLeft: number, b: Text, bLeft: number) =>
			md`Ships left: ${a} ${aLeft}, ${b} ${bLeft}`,
		// prettier-ignore
		bothPlace: md`Both players place their ships.`,
		yourBoard: "Your board",
		hintPlace:
			"Press Your board to place your ships. Only you see your board.",
		hintFire: "Press Your board to fire. Only you see your board.",
		// the last thing that happened, stored with the game for everyone
		// prettier-ignore
		bothReady: md`Both players are ready.`,
		missed: (player: Text, square: string) =>
			md`${player} fired at ${square} and missed.`,
		hit: (player: Text, square: string) =>
			md`${player} fired at ${square} and hit!`,
		sank: (player: Text, square: string, ship: Plain | string) =>
			md`${player} fired at ${square} and sank the ${ship}!`,
		sankLast: (player: Text, square: string, ship: Plain | string) =>
			md`${player} fired at ${square} and sank the ${ship}, the last ship!`,
		// a player's own board
		// prettier-ignore
		yourBoardTitle: md`**Your board**`,
		// prettier-ignore
		theirBoardTitle: md`**Their board**`,
		youWonGaveUp: (opponent: Text) => md`🏆 You won: ${opponent} gave up.`,
		youWon: (reason: string | Text | Plain) => md`🏆 You won: ${reason}.`,
		theyWonGaveUp: (opponent: Text) => md`🏆 ${opponent} won: you gave up.`,
		theyWon: (opponent: Text, reason: string | Text | Plain) =>
			md`🏆 ${opponent} won: ${reason}.`,
		waitingToPlace: (opponent: Text) =>
			md`Ready. Waiting for ${opponent} to place their ships.`,
		/** the ships still to place, by name */
		placeShips: (left: readonly (Plain | string)[]) =>
			md`Pick a letter and a number, then press Place ship.\nStill to place: ${joinPlain(left, ", ")}.`,
		/** after Place ship */
		// prettier-ignore
		pickShip: md`Pick a ship, then an arrow for the way it goes from the square.`,
		/** their board, before the game starts */
		// prettier-ignore
		placeOnYours: md`Go to your board to place your ships.`,
		// prettier-ignore
		allPlaced: md`Every ship is placed. Press Ready.`,
		waitingToFire: (opponent: Text) => md`Waiting for ${opponent} to fire.`,
		// prettier-ignore
		yourTurnTheirs: md`It's your turn. Pick a letter and a number on their board, then press Fire!`,
		// prettier-ignore
		yourTurnMine: md`It's your turn. Go to their board to fire.`,
		back: "‹ Back",
		goToTheirs: "Go to their board",
		goToYours: "Go to your board",
		placeShip: "Place ship",
		readyButton: "Ready",
		fire: "Fire!",
		refresh: "↻ Refresh",
		// a board press's errors
		cantMoveShips: "You can't move your ships now.",
		doesntFit: "That ship doesn't fit there.",
		cantFire: "You can't fire now.",
		alreadyFired: "You already fired there.",
		noGame: "This game no longer exists.",
		notYourBoard: "This isn't your board.",
		changed: "The game changed while you pressed. Try again.",
		/** the boards posted before the game could be played */
		notYourGame: "This isn't your game.",
		docs: {
			description:
				"Start a game of battleship against another member: sink their ships before they sink yours. The text command also answers to bs.",
			extendedDescription:
				"### How to play\n1. After someone joins, press Your board on the game. Only you see your board.\n2. Place each ship. Pick a letter and a number, press Place ship, then pick the ship and the way it goes.\n3. Press Ready.\n4. Take turns firing at the other player's board. Pick a letter and a number, then press Fire!\n\nThe game message shows whose turn it is and what each shot hit, never where the ships are.\n\n### Common problems\n- Your board doesn't show the other player's last shot → press ↻ Refresh. Only you see your board, so {Interpunct} can't update it until you press a button on it.",
			examples: ["battleship"],
		},
	},
	rockPaperScissors: {
		title: "Rock Paper Scissors",
		goal: "Pick what beats the other player's pick.",
		about: "Both pick at once. The picks show when both are in.",
		// prettier-ignore
		rules: md`- Both players pick rock, paper or scissors. Picks stay hidden until both have picked, and can't be changed.\n- Rock beats scissors, scissors beat paper, and paper beats rock.\n- The same pick is a tie.`,
		/** each pick's button, and its name in a sentence */
		choices: {
			rock: { label: "Rock", name: "rock" },
			paper: { label: "Paper", name: "paper" },
			scissors: { label: "Scissors", name: "scissors" },
		},
		/** a player's line: who, and whether they picked (never what) */
		player: (n: number, player: Text, picked: boolean) =>
			picked
				? md`Player ${n}: ${player} has picked.`
				: md`Player ${n}: ${player} hasn't picked yet.`,
		// prettier-ignore
		nobodyYet: md`Player 2: nobody yet. Pick to join.`,
		invited: (player: Text) => md`Player 2: ${player}, pick to join.`,
		tie: (choice: Plain | string) =>
			md`It's a tie: you both picked ${choice}.`,
		/** why the winner won, after the colon of the result */
		beats: (winner: Plain | string, loser: Plain | string) =>
			md`${winner} beats ${loser}`,
		// prettier-ignore
		hidden: md`-# Picks stay hidden until both players have picked.`,
		/** what the presser picked, for them alone */
		youPicked: (emoji: Text, choice: Plain | string) =>
			md`You picked ${emoji} ${choice}.`,
		alreadyPicked: (choice: Plain | string) =>
			md`You already picked ${choice}. Picks can't be changed.`,
		docs: {
			description:
				"Start a game of rock paper scissors. The first member to pick plays against you. Both players pick rock, paper or scissors with the buttons. Picks stay hidden until both players have picked, and you can't change yours. You need a second member, since you can't play against yourself. It works even when fun is turned off in {Command|settings}. The text command also answers to rps.",
		},
	},
	trivia: {
		title: "Trivia",
		about: "A question for the whole channel. Press your answer before the time is up.",
		/** the question's category and difficulty (opentdb.com's words) */
		source: (category: Text, difficulty: Text) =>
			md`-# ${category} · ${difficulty} · from [Open Trivia Database](<https://opentdb.com/>)`,
		head: (source: Text, question: Text) =>
			md`### Trivia\n${source}\n**${question}**`,
		/** `at`: when the answers close, in seconds since 1970 */
		closes: (head: Text, at: number) =>
			md`${head}\nAnswers close <t:${at}:R>.`,
		// prettier-ignore
		howToAnswer: md`-# Press an answer. Only you see what you picked, and you can change it until the time is up.`,
		/** an answer once the time is up: its letter, the answer and how many picked it */
		answer: (
			correct: boolean,
			letter: string,
			answer: Text,
			count: number,
		) =>
			correct
				? md`✅ ${letter} ${answer} · ${count}`
				: md`▫️ ${letter} ${answer} · ${count}`,
		winners: (winners: Text) => md`🏆 ${winners} got it right.`,
		// prettier-ignore
		nobody: md`Nobody got it right.`,
		/** under a question's result */
		another: "Another question",
		noQuestion:
			"Couldn't get a trivia question right now. Try again in a few seconds.",
		closed: (play: Text) =>
			md`This question has closed. For another one, use ${play}.`,
		/** an answer as a pick: its letter and the answer */
		pick: (letter: string, answer: Text) => md`${letter} ${answer}`,
		picked: (pick: Text) =>
			md`You picked ${pick}. You can change it until the time is up.`,
		changed: (pick: Text) => md`You changed your pick to ${pick}.`,
		docs: {
			description:
				"Ask a multiple-choice trivia question, and press your answer within 20 seconds. Questions come from opentdb.com. **Another question** under the answer asks the next one. Anyone in the channel can answer with the answer buttons. Only you see what you picked, and pressing another answer changes it. When the time is up, {Interpunct} shows the correct answer, how many picked each answer, and everyone who got it right, fastest first.",
			extendedDescription:
				'### Common problems\n- "This question has closed." → The time was up, or {Interpunct} restarted. Start another question.\n- "Couldn\'t get a trivia question right now. Try again in a few seconds." → wait a few seconds: opentdb.com limits how often it answers.',
			examples: ["trivia"],
		},
	},
	randomWord: {
		title: "Random Word",
		about: "The first to type the word wins a trophy.",
		needTrophies: (n: number) =>
			plural(n, {
				one: plain`You need ${n} trophy to set the word.`,
				other: plain`You need ${n} trophies to set the word.`,
			}),
		/** `at`: when the time is up, in seconds since 1970 */
		prompt: (at: number) =>
			md`### Random Word\nQuick, type the word in the picture! The first to type it gets a trophy.\nTime's up <t:${at}:R>.`,
		pickedBy: (player: Text, n: number) =>
			plural(n, {
				one: md`-# ${player} picked this word for ${n} trophy.`,
				other: md`-# ${player} picked this word for ${n} trophies.`,
			}),
		/** under a custom word's picture, when its trophies were spent elsewhere before it was posted */
		spentMeanwhile: md`The trophies for this word were spent on something else first, so nobody plays it.`,
		/** the picture's alt text */
		picture: "The word to type",
		typedFirst: (player: Text, word: Text, ms: number) =>
			ms < 100
				? md`🏆 ${player} typed **${word}** first, in under 0.1 seconds, and gets a trophy.`
				: md`🏆 ${player} typed **${word}** first, in ${seconds(ms)} seconds, and gets a trophy.`,
		theirTrophies: (n: number) =>
			md`-# Their trophies in this server: ${trophyCount(n)}`,
		nobody: (word: Text) =>
			md`Time's up. The word was **${word}**, and nobody typed it in time, so inter·punct gets the trophy.`,
		myTrophies: (n: number) =>
			md`-# inter·punct's trophies in this server: ${trophyCount(n)}`,
		docs: {
			description:
				"Post a random word as an image. The first member to type it wins a trophy. You have 10 seconds, and capitalization doesn't matter. The message says when the time is up. {Interpunct} answers under the picture with who typed it first, or, if nobody typed it in time, with the word, and wins the trophy itself. Trophies are counted per server. A member with 5 trophies can spend them to choose the word: {Slash|play} with the game Random Word and a word (slash only, so nobody sees the word first). The text command also answers to rw, randword and random word.",
			examples: ["randomword"],
		},
	},
	gettingOverIt: {
		title: "Getting Over It",
		about: "Climb a mountain on your own, one random step at a time.",
		climbs: (player: Text) =>
			md`-# ${player} climbs: press an arrow to move.`,
		/** a stored game's level that goi.json doesn't have */
		/** what only the player can do */
		onlyPlayer: "play this game",
		yourOwn: (play: Text) => md`To start your own, use ${play}.`,
		docs: {
			description:
				"Play a text version of Getting Over It with Bennett Foddy on your own. Press the arrows to climb. Each move has a random outcome, and the last five things that happened show on the message. Only the member who started the game can press its buttons, and the game names them.",
			examples: ["goi"],
		},
	},
	calculator: {
		title: "Calculator",
		about: "A calculator with buttons, just for you.",
		/** the buttons with letters: powers and clear */
		power: "xʸ",
		allClear: "AC",
		/** what only its player can do */
		onlyPlayer: "press this calculator's buttons",
		yourOwn: (play: Text) => md`To get your own, use ${play}.`,
		nothingToCalculate: "There is nothing to calculate.",
		docs: {
			description:
				"Open a calculator you use with buttons. It does + - × ÷ and powers (xʸ). ± changes the sign, ⌫ deletes a digit and AC clears. From {Slash|play}, only you see it. The text command posts it in the channel, and only you can press its buttons.",
			examples: ["calculator"],
		},
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		games: typeof en;
	}
}
