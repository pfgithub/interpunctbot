// The games' guide page, /help/games (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/games",
		title: "Games",
		summary:
			"Games members play in a channel with buttons, alone or against each other",
		short: `{Title|Games}

{Interpunct} has games your members play right in a channel. Most are for two players: one member starts a game, and someone else joins it.

{Heading|How to play}
1. Use {SlashMention|play}. Pick a game, and who to play against if you want someone in particular, then press Start.
2. {Interpunct} posts the game in the channel with Join and Cancel buttons (and Rules for most games). If you picked someone, only they can join, and they get a ping.
3. Take turns pressing the buttons on the board. The game says whose turn it is, and in small print what a press does. Only the player whose turn it is can move, but either player can give up at any time.
4. When the game is over, it says who won and why. Either player can press Rematch to challenge the other again.

Before anyone joins, the member who started the game (or the member they picked) can press Cancel. To try a game alone, pick yourself as the opponent.

A game keeps working for 90 days after its last button press. After that, its buttons say they stopped working.

{Heading|The games and their text commands}
Two players: {Command|tictactoe}, {Command|connect4}, {Command|checkers}, {Command|ultimatetictactoe}, {Command|infinitetictactoe}, {Command|papersoccer}, {Command|circlegame}, {Command|battleship}, {Command|rock_paper_scissors}
The whole channel: {Command|trivia}, {Command|randomword}
Alone: {Command|goi}, {Command|calculator}

{Heading|Turning games off}
Games are on by default. Fun commands and games in {Command|settings} → General turns them off for the whole server.

{Heading|Common problems}
- A button only redraws the game: the game had moved on since its buttons were drawn. Check the game, then press again.
- "These buttons stopped working because nobody used them for 90 days." or "This message is out of date" → Start a new game.
- "It's @member's turn." → Wait for the other player to move.
- "Only @member and @member can play this game." → The game is theirs. Start your own with {SlashMention|play}.
- "… challenged …, so only they can join." → The game is for someone else. Start your own with {SlashMention|play}.
- "Fun commands and games are turned off on this server." → Ask an admin to turn games on in {Command|settings} → General.
- Goi needs Use External Emojis in the channel.`,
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
{CmdSummary|goi}
{CmdSummary|calculator}`,
	}),
];
