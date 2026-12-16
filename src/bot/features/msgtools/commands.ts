// The old message tool commands (sendmsg is in channels/send.ts): editing and reading a
// message by its link is now on the message itself, Apps → interpunct → Edit or View
// source, so typing one says where it went.

import { moved, raw, type Command } from "../../framework";

/** "right-click it → Apps → interpunct → `action`", with the phone's way too. */
const onTheMessage = (what: string, action: string) => async () =>
	raw(
		`To ${what}, right-click it (on a phone, hold it), then **Apps** → **interpunct** → **${action}**.`,
	);

export const commands: Command[] = [
	moved("editmsg", onTheMessage("edit a message I sent", "Edit")),
	moved("updatemsg", onTheMessage("edit a message I sent", "Edit")),
	moved(
		"viewmsgsource",
		onTheMessage("see a message's text with its formatting", "View source"),
	),
];
