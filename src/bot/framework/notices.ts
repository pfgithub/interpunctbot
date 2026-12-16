// Notices for old command names (notice(), command.ts): what a command typed by an old name
// answers. A renamed, removed, moved or retired command keeps its old name as a notice
// (CLAUDE.md: removing a text command leaves a notice), so every feature uses these.

import { notice, type Command } from "./command";
import type { Ctx } from "./context";
import { markup, raw, type Text } from "./markup";
import {
	callOf,
	loadCommandPrefix,
	nameCommand,
	typedCommand,
	type CallArgs,
	type CommandForms,
} from "./naming";
import { fail, reply } from "./response";

export function renamed(
	oldName: string,
	newName: string,
	version = "3.0",
): Command {
	return notice(oldName.toLowerCase(), async (ctx) => {
		const prefix = await loadCommandPrefix(ctx);
		const help = await nameCommand(ctx, { slash: "help", text: "help" });
		const about = await nameCommand(ctx, { text: "about" });
		return fail(
			raw(
				`\`${typedCommand(prefix, oldName)}\` has been renamed to \`${typedCommand(prefix, newName)}\` as part of Interpunct Bot ${version}. See ${help.markdown} for more information. Join the support server in ${about.markdown} if you have any issues.`,
			),
		);
	});
}

/** `version`: the release that removed it; left out for removals since there are no versions */
export function removed(
	oldName: string,
	reason: string,
	version?: string,
): Command {
	return notice(oldName.toLowerCase(), async (ctx) => {
		const typed = typedCommand(await loadCommandPrefix(ctx), oldName);
		return fail(
			raw(
				`The command \`${typed}\` has been removed${version ? ` as part of inter·punct bot version ${version}` : ""}.\n\n${reason}\n> Join the support server to complain if this removal affects you: <https://interpunct.info/support>`,
			),
		);
	});
}

/** What a moved command says after "has a new home.": built when it's typed. */
export type MovedTo = (ctx: Ctx) => Promise<Text>;

/** A call to `cmd` as the reader types it (callOf), as markdown. */
export async function callMarkdown(
	ctx: Ctx,
	cmd: Command,
	args?: CallArgs,
): Promise<string> {
	return (await callOf(ctx, cmd, args)).markdown;
}

/**
 * Where the commands a panel replaced went: "`what` in one place now: /cmd`after`", with
 * /cmd as the reader types it (callOf, or nameCommand for its forms). `after` is markdown,
 * like ", then **Add a rank**." and ends the sentence.
 */
export function inOnePlace(
	what: string,
	cmd: Command | CommandForms,
	after: string,
): MovedTo {
	return async (ctx) => {
		const call =
			"textNames" in cmd
				? await callOf(ctx, cmd)
				: await nameCommand(ctx, cmd);
		return markup`${raw(what)} in one place now: ${call}${raw(after)}`;
	};
}

/**
 * An old command that a redesign replaced: typing it says, kindly, what to use now (it
 * didn't go away, it moved), whatever was typed after it. Text only: the new command is a
 * slash command of the same first word, so typing the old slash name finds it.
 */
export function moved(oldName: string, now: MovedTo): Command {
	return notice(oldName.toLowerCase(), async (ctx) => {
		const typed = typedCommand(await loadCommandPrefix(ctx), oldName);
		return reply(
			markup`${raw(`\`${typed}\``)} has a new home. ${await now(ctx)}`,
		);
	});
}

/**
 * An old command whose feature is gone on purpose: typing it says so and what to do
 * instead, whatever was typed after it.
 */
export function retired(oldName: string, instead: string): Command {
	return notice(oldName.toLowerCase(), () => reply(raw(instead)));
}
