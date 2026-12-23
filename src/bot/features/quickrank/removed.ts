// The quickrank setup commands that the /quickrank panel (panel.ts) replaces (`quickrank add
// named|time|reaction|provides`, `quickrank set role`, `quickrank remove role`,
// `quickrank list`): typing one says where it went. They have no slash forms.

import { inOnePlace, moved, type Command } from "../../framework";
import { quickrankCommand } from "./panel";

const IN_THE_PANEL = inOnePlace(
	(t) => t.quickrank.removed.what,
	quickrankCommand,
	(t) => t.quickrank.removed.after,
);

export const removedCommands: Command[] = [
	"quickrank add named",
	"quickrank add time",
	"quickrank add reaction",
	"quickrank add provides",
	"quickrank set role",
	"quickrank remove role",
	"quickrank list",
].map((name) => moved(name, IN_THE_PANEL, "quickrank"));
