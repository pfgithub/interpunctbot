// The games' guide page, /help/games (DG markup until Phase 5).

import type { DocsPage } from "../../framework";

export const gamesPage: DocsPage = {
	path: "/help/games",
	title: "Games",
	summary:
		"Games members play in a channel with buttons, alone or against each other",
	short: `{Title|Games}

{Interpunct} has games your members play right in a channel. Most are for two players: one member starts a game, and someone else joins it with a button.

{Heading|How to play}
1. Start a game, for example {Command|connect4}. {Interpunct} posts a message with Join Game and Cancel buttons (and Rules for most games).
2. Someone else presses Join Game. To try a game alone, press Join Game yourself, then Play against yourself.
3. Take turns pressing the buttons on the board. Only the player whose turn it is can move or give up.
4. Before anyone joins, the member who started the game can press Cancel.

A game keeps working for 90 days after its last button press. After that, its buttons say the game no longer exists.

{Heading|The games}
Two players: {Command|tictactoe}, {Command|connect4}, {Command|checkers}, {Command|ultimatetictactoe}, {Command|infinitetictactoe}, {Command|papersoccer}, {Command|circlegame}, {Command|battleship}, {Command|rock_paper_scissors}
The whole channel: {Command|trivia}, {Command|randomword}
Alone: {Command|goi}

{Heading|Turning games off}
Games are on by default. Fun commands and games in {Command|settings} → General turns them off for the whole server.

{Heading|Common problems}
- A button only redraws the game: the game had moved on since its buttons were drawn. Check the game, then press again.
- "These buttons stopped working because nobody used them for 90 days." or "This message is out of date" → Start a new game.
- "It's not your turn" or "You can't do that." → Wait for the other player to move.
- "Fun commands and games are turned off on this server." → Ask an admin to turn games on in {Command|settings} → General.
- Trivia needs Add Reactions and Manage Messages in the channel, and goi needs Use External Emojis.`,
	more: `{Heading|Two-player games}
{CmdSummary|tictactoe}
{CmdSummary|connect4}
{CmdSummary|checkers}
{CmdSummary|ultimatetictactoe}
{CmdSummary|infinitetictactoe}
{CmdSummary|papersoccer}
{CmdSummary|circlegame}
{CmdSummary|battleship}
{CmdSummary|rock_paper_scissors}

{Heading|Games for the whole channel}
{CmdSummary|trivia}
{CmdSummary|randomword}

{Heading|Single-player}
{CmdSummary|goi}`,
};
