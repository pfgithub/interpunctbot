import * as nr from "../../NewRouter";

nr.addDocsWebPage(
	"/help/games",
	"Games",
	"games",
	`{Title|Games}\n\n{Interpunct} has a variety of games.

{CmdSummary|tictactoe}
{CmdSummary|checkers}
{CmdSummary|circlegame}
{CmdSummary|papersoccer}
{CmdSummary|ultimate tictactoe}
{CmdSummary|infinite tictactoe}
{CmdSummary|connect4}
{CmdSummary|trivia}
{CmdSummary|randomword}

{Heading|Configuration}
Games are enabled by default.
{CmdSummary|fun}

`,
);
