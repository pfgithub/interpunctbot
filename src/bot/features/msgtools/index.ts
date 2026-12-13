// The message tools: write a message for the bot to send, edit the bot's messages, read a
// message's markdown; and the right-click menu (Apps → interpunct) with Edit, Use picture
// and View source.

import { messageAction, type Feature } from "../../framework";
import { memberMessageEditor } from "../welcome/panel";
import { commands, sendRoute } from "./commands";
import { usePicture } from "./picture";
import {
	canEdit,
	canReadSource,
	cannotEdit,
	cannotReadSource,
	editRoute,
	editor,
	source,
} from "./common";

export const msgtools: Feature = {
	name: "msgtools",
	commands,
	routes: [sendRoute, editRoute],
	// in menu order
	messageActions: [
		messageAction({
			id: "edit",
			label: "Edit",
			offer: canEdit,
			// a welcome or goodbye message as posted: its setting (UX proposal)
			run: async (ctx, m) =>
				cannotEdit(ctx, m) ??
				(await memberMessageEditor(ctx, m)) ??
				editor(m),
		}),
		// a picture someone posted, for a fancy design (UX proposal)
		usePicture,
		messageAction({
			id: "source",
			label: "View source",
			offer: canReadSource,
			run: (ctx, m) => cannotReadSource(ctx, m) ?? source(ctx, m),
		}),
	],
};
