// The help page that lists the settings commands (src/bot/features/settings), until the
// framework registers pages that aren't commands.

import * as nr from "../NewRouter";

nr.addDocsWebPage(
	"/help/configuration",
	"Configuration",
	"settings for general parts of inter·punct",
	`{Title|Configuration}

Some parts of {Interpunct} can be configured

{CmdSummary|set prefix}
{CmdSummary|set ShowErrors}
{CmdSummary|set ShowUnknownCommand}
{CmdSummary|set ManageBotRole}
{CmdSummary|fun}`,
);
