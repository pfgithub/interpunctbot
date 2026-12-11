// Notices for commands that were renamed or removed long ago: typing one says what
// replaced it, or why it's gone. The `settings …` notices stay on the old router
// (src/commands/removed.ts) while the old aliases `settings events welcome`/`goodbye`
// are there: a framework name can't share its first words with an old one.

import { arg, command, fail, raw, type Command } from "../../framework";

function renamed(oldName: string, newName: string, version = "3.0"): Command {
	const name = oldName.toLowerCase();
	return command({
		name,
		docs: {
			path: "/help/depricated/" + name.replace(" ", "/"),
			usage: name,
			description: "depricated",
			examples: [],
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
		},
		args: { rest: arg.optional(arg.words({ description: "Ignored" })) },
		slash: false,
		async run(ctx) {
			const prefix = ctx.guild
				? await ctx.guild.settings.getPrefix()
				: "";
			return fail(
				raw(
					`The command \`${prefix}${oldName}\` has been removed${version ? ` as part of inter·punct bot version ${version}` : ""}.\n\n${reason}\t\n> Join the support server to complain if this removal affects you: <https://interpunct.info/support>`,
				),
			);
		},
	});
}

export const removedCommands: Command[] = [
	renamed("spaceChannels", "channels spacing", "2.0"),
	removed(
		"channels spacing",
		"Unfortunately, discord has removed the ability for bots to put spaces in channel names.",
		"3.0",
	),
	// as registered: "3.0" is its reason
	removed("listRoles", "3.0", "3.0"),
	// removed during the cleanup, without a version
	removed(
		"vote",
		"Discord has built-in polls now: use the + button next to the message box, then Create Poll.",
	),
	removed(
		"vote2",
		"Discord has built-in polls now: use the + button next to the message box, then Create Poll.",
	),
	removed("spyfall", "It hadn't worked for a long time."),
];
