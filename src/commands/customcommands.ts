import * as nr from "../NewRouter";

// The custom commands' help pages; their commands are the customCommands feature's
// (src/bot/features/customCommands).

nr.addDocsWebPage(
	"/help/customcommands",
	"Custom Commands",
	"custom commands config",
	`{Title|Custom Commands}
inter·punct has the ability to create custom commands and quote lists.

{CmdSummary|command add}
{CmdSummary|command remove}
- {Code|/command list} — list the custom commands and quote lists on the server
{LinkSummary|/help/customcommands/quotes}
`,
);

nr.addDocsWebPage(
	"/help/customcommands/quotes",
	"Quote Lists",
	"create custom commands with a list of quotes",
	`{Title|Quote Lists}
{CmdSummary|lists list}
{CmdSummary|lists add}
{CmdSummary|lists edit}
{CmdSummary|command remove}`,
);
