// The old welcome and goodbye commands (`ip!messages set|remove welcome|goodbye`, also
// `settings events welcome|goodbye`), replaced by the panel (panel.ts): typing one says
// where it went. Their slash forms (/msgs user_join|user_leave set|off) are gone.

import { inOnePlace, moved, type Command } from "../../framework";
import { messagesCommand } from "./panel";

const IN_THE_PANEL = inOnePlace(
	"The welcome and goodbye messages are set up",
	messagesCommand,
	", then **Edit** on the message.",
);

export const removedCommands: Command[] = [
	"messages set welcome",
	"messages set goodbye",
	"messages remove welcome",
	"messages remove goodbye",
	"settings events welcome",
	"settings events goodbye",
].map((name) => moved(name, IN_THE_PANEL));
