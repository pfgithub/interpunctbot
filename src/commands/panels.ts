import * as nr from "../NewRouter";
import * as paneleditor from "./fun/buttongames/paneleditor";
import { createGame, renderGame } from "./fun/buttongames/core";

nr.addDocsWebPage(
	"/help/buttons",
	"Buttons",
	"buttons",
	`{Title|Games}\n\n{Interpunct} can help you create buttons to give people roles
and other things.

{CmdSummary|grantrolebtn}
{CmdSummary|newpanel}
{CmdSummary|editpanel}
{CmdSummary|sendpanel}

`,
);

nr.globalCommand(
	"/help/buttons/newpanel",
	"newpanel",
	{
		usage: "newpanel",
		description: "Create a new button panel",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const game_id = await createGame(
			paneleditor.PanelEditor,
			await paneleditor.PanelEditor.init(
				{ author_id: info.message.author.id },
				{ mode: "new" },
				info,
			),
		);
		await renderGame(info, game_id);
	},
);

nr.globalCommand(
	"/help/buttons/editpanel",
	"editpanel",
	{
		usage: "editpanel {Optional|panel name}",
		description: "edit a button panel",
		examples: [],
		perms: { fun: true },
	},
	nr.list(...nr.a.words()),
	async ([panel_name], info) => {
		const game_id = await createGame(
			paneleditor.PanelEditor,
			await paneleditor.PanelEditor.init(
				{ author_id: info.message.author.id },
				{ mode: "edit", search: panel_name || undefined },
				info,
			),
		);
		await renderGame(info, game_id);
	},
);

nr.globalCommand(
	"/help/buttons/sendpanel",
	"sendpanel",
	{
		usage: "sendpanel {Optional|panel name}",
		description: "Send a button panel",
		examples: [],
		perms: { fun: true },
	},
	nr.list(...nr.a.words()),
	async ([panel_name], info) => {
		const game_id = await createGame(
			paneleditor.PanelEditor,
			await paneleditor.PanelEditor.init(
				{ author_id: info.message.author.id },
				{ mode: "send", search: panel_name || undefined },
				info,
			),
		);
		await renderGame(info, game_id);
	},
);
