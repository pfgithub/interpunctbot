// Notices for commands that were renamed or removed long ago: typing one says what
// replaced it, or why it's gone. The welcome feature has its own (`messages set welcome`,
// `settings events welcome`, …).

import {
	arg,
	command,
	fail,
	raw,
	reply,
	type Command,
	type CommandDocs,
} from "../../framework";
import { beforeCommand } from "../../framework/naming";

type NoticeKind = "renamed" | "removed" | "moved" | "retired";

/**
 * A notice's help page: hidden, and it only says the notice's kind. The paths are the
 * ones bot replies and old links point at (website/redirects.json): renamed pages are
 * under /help/deprecated/ with the first word as a folder, removed pages keep the name's
 * spaces (dashes on the website), and moved and retired pages make each word a folder.
 */
function noticeDocs(kind: NoticeKind, name: string): CommandDocs {
	const paths: Record<NoticeKind, string> = {
		renamed: "/help/deprecated/" + name.replace(" ", "/"),
		removed: "/help/removed/" + name,
		moved: "/help/moved/" + name.replace(/ /g, "/"),
		retired: "/help/retired/" + name.replace(/ /g, "/"),
	};
	return {
		path: paths[kind],
		usage: name,
		description: kind,
		examples: [],
		hidden: true,
	};
}

function renamed(oldName: string, newName: string, version = "3.0"): Command {
	const name = oldName.toLowerCase();
	return command({
		name,
		docs: noticeDocs("renamed", name),
		args: {},
		slash: false,
		run: () =>
			fail(
				raw(
					`\`${oldName}\` has been renamed to \`${newName}\` as part of Interpunct Bot ${version}. See \`help\` for more information. Join the support server in \`about\` if you have any issues.`,
				),
			),
	});
}

/** `version`: the release that removed it; left out for removals since there are no versions */
export function removed(
	oldName: string,
	reason: string,
	version?: string,
): Command {
	const name = oldName.toLowerCase();
	return command({
		name,
		docs: noticeDocs("removed", name),
		args: { rest: arg.optional(arg.words({ description: "Ignored" })) },
		slash: false,
		async run(ctx) {
			const prefix = ctx.guild
				? beforeCommand(await ctx.guild.settings.getPrefix())
				: "";
			return fail(
				raw(
					`The command \`${prefix}${oldName}\` has been removed${version ? ` as part of inter·punct bot version ${version}` : ""}.\n\n${reason}\t\n> Join the support server to complain if this removal affects you: <https://interpunct.info/support>`,
				),
			);
		},
	});
}

/**
 * An old command that a redesign replaced: typing it says, kindly, what to use now (it
 * didn't go away, it moved), whatever was typed after it. Text only: the new command is a
 * slash command of the same first word, so typing the old slash name finds it.
 */
export function moved(oldName: string, now: string): Command {
	const name = oldName.toLowerCase();
	return command({
		name,
		docs: noticeDocs("moved", name),
		args: { rest: arg.optional(arg.words({ description: "Ignored" })) },
		slash: false,
		async run(ctx) {
			const prefix = ctx.guild
				? beforeCommand(await ctx.guild.settings.getPrefix())
				: "";
			return reply(raw(`\`${prefix}${oldName}\` has a new home. ${now}`));
		},
	});
}

/**
 * An old command whose feature is gone on purpose: typing it says so and what to do
 * instead, whatever was typed after it.
 */
export function retired(oldName: string, instead: string): Command {
	const name = oldName.toLowerCase();
	return command({
		name,
		docs: noticeDocs("retired", name),
		args: { rest: arg.optional(arg.words({ description: "Ignored" })) },
		slash: false,
		run: () => reply(raw(instead)),
	});
}

/** where the old /set settings are now */
export const GENERAL =
	"Open `/settings` (or mention inter·punct and type settings), then **General**.";

const NO_CHANNEL_SPACES =
	"Unfortunately, discord has removed the ability for bots to put spaces in channel names.";
const USE_POLLS =
	"Discord has built-in polls now: use the + button next to the message box, then Create Poll.";

export const removedCommands: Command[] = [
	renamed("spaceChannels", "channels spacing", "2.0"),
	removed("channels spacing", NO_CHANNEL_SPACES, "3.0"),
	removed(
		"listRoles",
		"To see a role's ID, turn on Developer Mode in Discord's settings (Advanced), then right-click the role in Server Settings → Roles and choose Copy Role ID.",
		"3.0",
	),
	// removed without a version number
	removed("vote", USE_POLLS),
	removed("vote2", USE_POLLS),
	removed("spyfall", "It hadn't worked for a long time."),
	// the old `settings` command and its subcommands
	removed(
		"settings listroles",
		"Discord now has a builtin way for you to get the ID of roles by right clicking a role in the Roles section of settings. Also, most interpunct commands will now accept a role name instead of ID.",
		"3.0",
	),
	moved("settings prefix", GENERAL),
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
	renamed("settings logging", "log <enable/disable>"),
	renamed("settings events", "messages"),
	moved("settings unknownCommandMessages", GENERAL),
	moved("settings commandFailureMessages", GENERAL),
	removed("settings autospaceChannels", NO_CHANNEL_SPACES, "3.0"),
	// `settings` itself is the settings panel now (settings/home.ts)
];
