// The text commands that added, changed and removed custom commands before /savedreplies
// (panel.ts) did it all, and the panel's old name (`ip!command`, /command): typing one says
// where it moved.

import {
	callOf,
	inOnePlace,
	moved,
	movedSlash,
	type Command,
	type MovedSlash,
	type MovedTo,
} from "../../framework";
import { savedRepliesCommand } from "./panel";

const REPLIES_IN_THE_PANEL = inOnePlace(
	(t) => t.customCommands.removed.repliesWhat,
	savedRepliesCommand,
	(t) => t.customCommands.removed.repliesAfter,
);

const LISTS_IN_THE_PANEL = inOnePlace(
	(t) => t.customCommands.removed.listsWhat,
	savedRepliesCommand,
	(t) => t.customCommands.removed.listsAfter,
);

const REMOVED_IN_THE_PANEL = inOnePlace(
	(t) => t.customCommands.removed.removedWhat,
	savedRepliesCommand,
	(t) => t.customCommands.removed.removedAfter,
);

const RENAMED: MovedTo = async (ctx) =>
	ctx.t.customCommands.removed.renamed(
		await callOf(ctx, savedRepliesCommand),
	);

export const movedSlashCommands: MovedSlash[] = [
	movedSlash("command", RENAMED, "replies"),
];

export const removedCommands: Command[] = [
	moved("command", RENAMED, "replies"),
	moved("command add", REPLIES_IN_THE_PANEL, "replies"),
	moved("lists add", LISTS_IN_THE_PANEL, "replies"),
	moved("lists edit", LISTS_IN_THE_PANEL, "replies"),
	moved("command remove", REMOVED_IN_THE_PANEL, "replies"),
	moved("lists remove", REMOVED_IN_THE_PANEL, "replies"),
	moved("list remove", REMOVED_IN_THE_PANEL, "replies"),
];
