// Notices for commands that were renamed or removed long ago: typing one says, in the
// same words as every moved or retired command (framework/notices.ts), where its job is
// now, or why it's gone and what to do instead. The welcome feature has its own
// (`messages set welcome`, `settings events welcome`, …).

import {
	callOf,
	markup,
	moved,
	nameCommand,
	raw,
	retired,
	type Command,
	type MovedTo,
} from "../../framework";
import { autobanCommand } from "../autoban/panel";
import { emojiCommand } from "../emoji/commands";
import { LOGS_GONE } from "../logging/commands";
import { quickrankCommand } from "../quickrank/panel";
import { messagesCommand } from "../welcome/panel";

const NO_CHANNEL_SPACES =
	"Discord doesn't let bots put spaces in channel names.";
const ROLE_IDS =
	"To see a role's ID, turn on Developer Mode in Discord's settings (Advanced), then right-click the role in Server Settings → Roles and choose Copy Role ID.";
const USE_POLLS =
	"Discord has polls of its own: press the + next to the message box, then Create Poll.";

/** "Use /cmd." for a command of another feature, by its forms. */
const use =
	(forms: Parameters<typeof nameCommand>[1], after = "."): MovedTo =>
	async (ctx) =>
		markup`Use ${await nameCommand(ctx, forms)}${raw(after)}`;

/** "Use /cmd" for a command object, with `after` ending the sentence. */
const useCommand =
	(cmd: Command, after = "."): MovedTo =>
	async (ctx) =>
		markup`Use ${await callOf(ctx, cmd)}${raw(after)}`;

export const removedCommands: Command[] = [
	retired("spaceChannels", NO_CHANNEL_SPACES),
	retired("channels spacing", NO_CHANNEL_SPACES),
	retired("listRoles", ROLE_IDS),
	retired("vote", USE_POLLS),
	retired("vote2", USE_POLLS),
	retired("spyfall", use({ slash: "play" }, " for the games I have.")),
	// the old `settings` command and its subcommands; `settings` itself is the settings
	// panel now (settings/home.ts)
	retired("settings listroles", ROLE_IDS),
	moved(
		"settings lists",
		use({ text: "lists add" }, " to make a quote list."),
	),
	moved(
		"settings discmoji",
		useCommand(emojiCommand, " to choose who can use an emoji."),
	),
	moved(
		"settings rankmoji",
		useCommand(
			quickrankCommand,
			", then **Edit** on a rank, to set its emoji.",
		),
	),
	retired("settings permreplacements", "It was never finished."),
	moved(
		"settings speedrun",
		use({ slash: "speedrun set", text: "speedrun set" }),
	),
	moved("settings nameScreening", useCommand(autobanCommand)),
	retired("settings logging", LOGS_GONE),
	moved("settings events", useCommand(messagesCommand)),
	retired("settings autospaceChannels", NO_CHANNEL_SPACES),
];
