// The panel commands moved to /panel (builder.ts): newpanel, editpanel, sendpanel and
// grantrolebtn answer with where (UX proposal), and the old prompt answers (givetext,
// giverole, giveemoji) say the same.

import { callMarkdown, moved, type MovedTo } from "../channels/removed";
import { panelCommand } from "./builder";

const NOW: MovedTo = async (ctx) =>
	`Messages with buttons are made in one place now: ${await callMarkdown(ctx, panelCommand)}, then **Add role buttons** and **Post**. To change one you posted, right-click it → **Apps** → **interpunct** → **Edit buttons**.`;

export const commands = [
	moved("newpanel", NOW),
	moved("editpanel", NOW),
	moved("sendpanel", NOW),
	moved("grantrolebtn", NOW),
	moved("givetext", NOW),
	moved("giverole", NOW),
	moved("giveemoji", NOW),
];
