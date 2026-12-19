// The old message tool commands (sendmsg is in channels/send.ts): editing and reading a
// message by its link is on the message itself, Apps → Edit message or View source, so
// typing one says where it went.

import { moved, type Command, type MovedTo } from "../../framework";

/** "right-click it → Apps → Edit message", with the phone's way too. */
const toEdit: MovedTo = async (ctx) => ctx.t.msgtools.moved.edit;

export const commands: Command[] = [
	moved("editmsg", toEdit),
	moved("updatemsg", toEdit),
	moved("viewmsgsource", async (ctx) => ctx.t.msgtools.moved.source),
];
