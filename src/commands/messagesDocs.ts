import * as nr from "../NewRouter";

nr.addDocsWebPage(
	"/help/messages",
	"Welcome/Goodbye Messages",
	"welcome/goodbye messages",
	`{Title|Welcome/Goodbye Messages}

{CmdSummary|messages set welcome}
{CmdSummary|messages remove welcome}
{CmdSummary|messages set goodbye}
{CmdSummary|messages remove goodbye}`,
);
