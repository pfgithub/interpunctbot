// Notices for commands that were renamed or removed long ago: typing one says what
// replaced it, or why it's gone. The welcome feature has its own (`messages set welcome`,
// `settings events welcome`, …).

import {
	arg,
	callOf,
	command,
	fail,
	raw,
	reply,
	type Command,
	type Ctx,
} from "../../framework";
import { beforeCommand } from "../../framework/naming";

function renamed(oldName: string, newName: string, version = "3.0"): Command {
	const name = oldName.toLowerCase();
	return command({
		name,
		docs: {
			path: "/help/deprecated/" + name.replace(" ", "/"),
			usage: name,
			description: "renamed",
			examples: [],
			hidden: true,
		},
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
		docs: {
			path: "/help/removed/" + name,
			usage: name,
			description: "removed",
			examples: [],
			hidden: true,
		},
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
/** What a moved command says after "has a new home.": built when it's typed. */
export type MovedTo = (ctx: Ctx) => Promise<string>;

/** A call to `cmd` as the reader types it (callOf), as markdown. */
export async function callMarkdown(ctx: Ctx, cmd: Command): Promise<string> {
	return (await callOf(ctx, cmd)).markdown;
}

export function moved(oldName: string, now: MovedTo): Command {
	const name = oldName.toLowerCase();
	return command({
		name,
		docs: {
			path: "/help/moved/" + name.replace(/ /g, "/"),
			usage: name,
			description: "moved",
			examples: [],
			hidden: true,
		},
		args: { rest: arg.optional(arg.words({ description: "Ignored" })) },
		slash: false,
		async run(ctx) {
			const prefix = ctx.guild
				? beforeCommand(await ctx.guild.settings.getPrefix())
				: "";
			return reply(
				raw(
					`\`${prefix}${oldName}\` has a new home. ${await now(ctx)}`,
				),
			);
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
		docs: {
			path: "/help/retired/" + name.replace(/ /g, "/"),
			usage: name,
			description: "retired",
			examples: [],
			hidden: true,
		},
		args: { rest: arg.optional(arg.words({ description: "Ignored" })) },
		slash: false,
		run: () => reply(raw(instead)),
	});
}

export const removedCommands: Command[] = [
	renamed("spaceChannels", "channels spacing", "2.0"),
	removed(
		"channels spacing",
		"Unfortunately, discord has removed the ability for bots to put spaces in channel names.",
		"3.0",
	),
	removed(
		"listRoles",
		"To see a role's ID, turn on Developer Mode in Discord's settings (Advanced), then right-click the role in Server Settings → Roles and choose Copy Role ID.",
		"3.0",
	),
	// removed without a version number
	removed(
		"vote",
		"Discord has built-in polls now: use the + button next to the message box, then Create Poll.",
	),
	removed(
		"vote2",
		"Discord has built-in polls now: use the + button next to the message box, then Create Poll.",
	),
	removed("spyfall", "It hadn't worked for a long time."),
	// the old `settings` command and its subcommands
	removed(
		"settings listroles",
		"Discord now has a builtin way for you to get the ID of roles by right clicking a role in the Roles section of settings. Also, most interpunct commands will now accept a role name instead of ID.",
		"3.0",
	),
	renamed("settings lists", "lists [add/edit/remove]"),
	renamed("settings discmoji", "emoji"),
	renamed("settings rankmoji", "emoji"),
	removed(
		"settings permreplacements",
		"Permreplacements were never tested and probably didn't work.",
		"3.0",
	),
	renamed("settings speedrun", "speedrun <add/remove/default>"),
	renamed("settings nameScreening", "autoban"),
	renamed("settings logging", "log <enable/disable>"),
	renamed("settings events", "messages"),
	renamed("settings autospaceChannels", "space channels automatically"),
	// `settings` itself is the settings panel now (settings/home.ts)
];
