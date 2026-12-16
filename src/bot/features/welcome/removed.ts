// The old welcome and goodbye commands (`ip!messages set|remove welcome|goodbye`, also
// `settings events welcome|goodbye`), replaced by the panel (panel.ts): typing one says
// where it went. Their slash forms (/msgs user_join|user_leave set|off) are gone.

import {
	moved,
	type Command,
	type MovedTo,
	callOf,
	markup,
} from "../../framework";
import { messagesCommand } from "./panel";

const IN_THE_PANEL: MovedTo = async (ctx) =>
	markup`The welcome and goodbye messages are set up in one place now: ${await callOf(ctx, messagesCommand)}, then **Edit** on the message.`;

export const commands: Command[] = [
	"messages set welcome",
	"messages set goodbye",
	"messages remove welcome",
	"messages remove goodbye",
	"settings events welcome",
	"settings events goodbye",
].map((name) => moved(name, IN_THE_PANEL));
