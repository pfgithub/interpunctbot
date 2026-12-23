// The message tools: the Send form's route (write.ts; /send is in channels/send.ts), and
// the message commands (right-click a message, Apps) Edit message, View source and Delete
// from here down (channels/purge.ts); the old commands that did these by a message link
// say where they went.

import { messageCommand, type Feature } from "../../framework";
import { commands } from "./commands";
import { editRefusal, editRoute, editor } from "./edit";
import { source, sourceRefusal } from "./source";
import { sendAgain, sendRoute } from "./write";
import { purgeFromHere } from "../channels/purge";

export const msgtools: Feature = {
	name: "msgtools",
	commands,
	routes: [sendRoute, editRoute],
	elements: [sendAgain],
	// in Apps order
	messageCommands: [
		messageCommand({
			name: "Edit message",
			oldId: "edit",
			// Manage Messages there (editRefusal checks it in the message's channel)
			requires: { guild: true, runner: ["manage_messages_here"] },
			// a welcome or goodbye message as posted: its setting
			run: async (ctx, m) =>
				editRefusal(ctx, m) ??
				(await ctx.features.editorFor(m)) ??
				editor(ctx, m),
		}),
		messageCommand({
			name: "View source",
			oldId: "source",
			requires: { guild: true },
			run: (ctx, m) => sourceRefusal(ctx, m) ?? source(ctx, m),
		}),
		// last: the one that can't be undone (purge asks first)
		purgeFromHere,
	],
};
export { en as stringsEn } from "./strings.en";
