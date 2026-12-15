// help, about and invite: help and about open the help panel (panel.ts, which has the
// help command too), invite answers with the link.

import { command, raw, reply } from "../../framework";
import { helpCommand, openHelp } from "./panel";

const about = command({
	name: "about",
	slash: false,
	docs: {
		usage: "about",
		description:
			"Show who runs inter·punct, the invite link and the support server.",
		examples: [
			{
				in: "about",
				out: "The about page, ending with a link to {Link|https://interpunct.info/about}",
			},
		],
	},
	args: {},
	run: (ctx) => openHelp(ctx, "/about"),
});

const invite = command({
	name: "invite",
	slash: false,
	docs: {
		usage: "invite",
		description: "Get the link to add inter·punct to a server.",
		examples: [
			{
				in: "invite",
				out: "Invite: {Link|https://interpunct.info/invite}",
			},
		],
	},
	args: {},
	run: () => reply(raw("Invite: <https://interpunct.info/invite>")),
});

export const commands = [helpCommand, about, invite];
