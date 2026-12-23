// Notices for commands that were renamed or removed long ago: typing one says, in the
// same words as every moved or retired command (framework/notices.ts), where its job is
// now, or why it's gone and what to do instead. The welcome feature has its own
// (`messages set welcome`, `settings events welcome`, …).

import {
	moved,
	nameCommand,
	retired,
	type Catalog,
	type Command,
	type Ctx,
	type MovedTo,
	type Text,
} from "../../framework";

type Removed = Catalog["channels"]["removed"];

/** A notice's text from the catalog. */
const say =
	(text: (r: Removed) => Text): MovedTo =>
	async (ctx: Ctx) =>
		text(ctx.t.channels.removed);

const NO_CHANNEL_SPACES = say((r) => r.noChannelSpaces);
const ROLE_IDS = say((r) => r.roleIds);
const USE_POLLS = say((r) => r.usePolls);

/** "Use /cmd …" for a command of another feature, by its forms. */
const use =
	(
		forms: Parameters<typeof nameCommand>[1],
		text: (r: Removed, command: Text) => Text = (r, command) =>
			r.use(command),
	): MovedTo =>
	async (ctx) =>
		text(ctx.t.channels.removed, await nameCommand(ctx, forms));

export const removedCommands: Command[] = [
	retired("spaceChannels", NO_CHANNEL_SPACES),
	retired("channels spacing", NO_CHANNEL_SPACES),
	retired("listRoles", ROLE_IDS),
	retired("vote", USE_POLLS),
	retired("vote2", USE_POLLS),
	retired(
		"spyfall",
		use({ slash: "play" }, (r, c) => r.useForGames(c)),
	),
	// the old `settings` command and its subcommands; `settings` itself is the settings
	// panel now (settings/home.ts)
	retired("settings listroles", ROLE_IDS),
	moved(
		"settings lists",
		use({ slash: "savedreplies", text: "savedreplies" }, (r, c) =>
			r.useForLists(c),
		),
		"replies",
	),
	moved(
		"settings discmoji",
		use({ slash: "emoji", text: "emoji" }, (r, c) => r.useForEmoji(c)),
	),
	moved(
		"settings rankmoji",
		use({ slash: "quickrank", text: "quickrank" }, (r, c) =>
			r.useForRankEmoji(c),
		),
		"quickrank",
	),
	retired(
		"settings permreplacements",
		say((r) => r.permReplacements),
	),
	moved(
		"settings speedrun",
		use({ slash: "speedrun-setup", text: "speedrun setup" }, (r, c) =>
			r.useForSpeedrun(c),
		),
		"speedrun",
	),
	moved(
		"settings nameScreening",
		use({ slash: "autoban", text: "autoban" }),
		"autoban",
	),
	moved(
		"settings events",
		use({ slash: "welcome", text: "welcome" }),
		"welcome",
	),
	retired("settings autospaceChannels", NO_CHANNEL_SPACES),
];
