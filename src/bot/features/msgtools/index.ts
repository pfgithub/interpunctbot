// The message tools: the Send form's route (write.ts; /send is in channels/send.ts), and
// the right-click menu (Apps → interpunct) with Edit, View source and Delete from here
// down (channels/purge.ts); the old commands that
// did these by a message link say where they went.

import { messageAction, type Feature } from "../../framework";
import { commands } from "./commands";
import { canEdit, editRefusal, editRoute, editor } from "./edit";
import { canReadSource, source, sourceRefusal } from "./source";
import { sendRoute } from "./write";
import { purgeFromHere } from "../channels/purge";

export const msgtools: Feature = {
	name: "msgtools",
	commands,
	routes: [sendRoute, editRoute],
	// in menu order
	messageActions: [
		messageAction({
			id: "edit",
			label: (t) => t.msgtools.actions.edit,
			offer: canEdit,
			// a welcome or goodbye message as posted: its setting
			run: async (ctx, m) =>
				editRefusal(ctx, m) ??
				(await ctx.features.editorFor(m)) ??
				editor(ctx, m),
		}),
		messageAction({
			id: "source",
			label: (t) => t.msgtools.actions.source,
			offer: canReadSource,
			run: (ctx, m) => sourceRefusal(ctx, m) ?? source(ctx, m),
		}),
		// last: the one that can't be undone (purge asks first)
		purgeFromHere,
	],
};
export { en as stringsEn } from "./strings.en";
