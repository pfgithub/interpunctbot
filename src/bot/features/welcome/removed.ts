// The old welcome and goodbye commands (`ip!messages set|remove welcome|goodbye`, also
// `settings events welcome|goodbye`), replaced by the panel (panel.ts): typing one says
// where it went. Their slash forms (/msgs user_join|user_leave set|off) are gone. The
// panel's own old names, `ip!messages` and /msgs setup, say it's /welcome now.

import {
	callOf,
	inOnePlace,
	moved,
	movedSlash,
	type Command,
	type MovedSlash,
	type MovedTo,
} from "../../framework";
import { welcomeCommand } from "./panel";

const IN_THE_PANEL = inOnePlace(
	(t) => t.welcome.removed.what,
	welcomeCommand,
	(t) => t.welcome.removed.after,
);

const RENAMED: MovedTo = async (ctx) =>
	ctx.t.welcome.removed.renamed(await callOf(ctx, welcomeCommand));

export const removedCommands: Command[] = [
	...[
		"messages set welcome",
		"messages set goodbye",
		"messages remove welcome",
		"messages remove goodbye",
		"settings events welcome",
		"settings events goodbye",
	].map((name) => moved(name, IN_THE_PANEL, "welcome")),
	moved("messages", RENAMED, "welcome"),
];

export const movedSlashCommands: MovedSlash[] = [
	movedSlash("msgs setup", RENAMED, "welcome"),
];
