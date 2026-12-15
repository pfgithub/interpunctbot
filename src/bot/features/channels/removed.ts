// Notices for commands that were renamed or removed long ago: typing one says what
// replaced it, or why it's gone. The welcome feature has its own (`messages set welcome`,
// `settings events welcome`, …).

import { removed, renamed, type Command } from "../../framework";

const NO_CHANNEL_SPACES =
	"Discord no longer lets bots put spaces in channel names.";
const ROLE_IDS =
	"To see a role's ID, turn on Developer Mode in Discord's settings (Advanced), then right-click the role in Server Settings → Roles and choose Copy Role ID.";
const USE_POLLS =
	"Discord has built-in polls now: use the + button next to the message box, then Create Poll.";

export const removedCommands: Command[] = [
	renamed("spaceChannels", "channels spacing", "2.0"),
	removed("channels spacing", NO_CHANNEL_SPACES, "3.0"),
	removed("listRoles", ROLE_IDS, "3.0"),
	// removed without a version number
	removed("vote", USE_POLLS),
	removed("vote2", USE_POLLS),
	removed("spyfall", "It hadn't worked for a long time."),
	// the old `settings` command and its subcommands
	removed("settings listroles", ROLE_IDS, "3.0"),
	renamed("settings lists", "lists [add/edit/remove]"),
	renamed("settings discmoji", "emoji"),
	renamed("settings rankmoji", "emoji"),
	removed(
		"settings permreplacements",
		"Permreplacements were never tested and probably didn't work.",
		"3.0",
	),
	renamed("settings speedrun", "speedrun set"),
	renamed("settings nameScreening", "autoban"),
	removed("settings logging", "Discord's rules for message logs changed."),
	renamed("settings events", "messages"),
	removed("settings autospaceChannels", NO_CHANNEL_SPACES, "3.0"),
	// `settings` itself is the settings panel now (settings/home.ts)
];
