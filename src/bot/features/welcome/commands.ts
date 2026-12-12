// The old welcome and goodbye commands (`ip!messages set|remove welcome|goodbye`, also
// `settings events welcome|goodbye`), replaced by the panel (panel.ts): typing one says
// so. Their slash forms (/msgs user_join|user_leave set|off) are gone.

import type { Command } from "../../framework";
import { removed } from "../channels/removed";

const REASON =
	"The welcome and goodbye messages are set up in a panel now: use `messages` (or `/msgs setup`), then **Edit**.";

export const commands: Command[] = [
	"messages set welcome",
	"messages set goodbye",
	"messages remove welcome",
	"messages remove goodbye",
	"settings events welcome",
	"settings events goodbye",
].map((name) => removed(name, REASON));
