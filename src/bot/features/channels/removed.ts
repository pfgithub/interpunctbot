// Notices for commands that were renamed or removed long ago: typing one says, in the
// same words as every moved or retired command (framework/notices.ts), where its job is
// now, or why it's gone and what to do instead. The welcome feature has its own
// (`messages set welcome`, `settings events welcome`, …).

import {
	markup,
	moved,
	nameCommand,
	raw,
	retired,
	type Command,
	type MovedTo,
} from "../../framework";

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
		use(
			{ slash: "command", text: "command" },
			", then **Add a quote list**, to make a quote list.",
		),
	),
	moved(
		"settings discmoji",
		use(
			{ slash: "emoji", text: "emoji" },
			" to choose who can use an emoji.",
		),
	),
	moved(
		"settings rankmoji",
		use(
			{ slash: "quickrank", text: "quickrank" },
			", then **Edit** on a rank, to set its emoji.",
		),
	),
	retired("settings permreplacements", "It was never finished."),
	moved(
		"settings speedrun",
		use(
			{ slash: "speedrun", text: "speedrun" },
			", then **Choose a game**.",
		),
	),
	moved("settings nameScreening", use({ slash: "autoban", text: "autoban" })),
	moved("settings events", use({ slash: "msgs setup", text: "messages" })),
	retired("settings autospaceChannels", NO_CHANNEL_SPACES),
];
