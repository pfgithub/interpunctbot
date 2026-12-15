// A call to a command, with arguments, written the way the reader uses commands: the text
// form with the server's prefix on text commands, the slash command (a mention, then its
// options as `name:value`) on slash commands and presses. A command with one form is
// always written in that form. Messages that tell someone what to type next use this, so
// a renamed command or argument changes them too.

import { ownGet } from "../../lib/safekeys";
import type { Command } from "./command";
import type { Ctx } from "./context";
import { slashMention } from "./markup";
import { ArgError } from "./args";
import { usageErrorText } from "./docs";
import { md, raw, type Text } from "./message";
import { fail, type Response } from "./response";
import { beforeCommand, code } from "./naming";

/** Argument values by the command's argument names; the text form takes them in order. */
export type CallArgs = { readonly [name: string]: string | undefined };

/** The values of `args`, in the order of the command's arguments. */
function inOrder(cmd: Command, args: CallArgs): [string, string][] {
	for (const name of Object.keys(args))
		if (!Object.hasOwn(cmd.args, name))
			throw new Error(`${cmd.name} has no argument ${name}`);
	return Object.keys(cmd.args).flatMap((name) => {
		const value = ownGet(args, name);
		return value === undefined ? [] : [[name, value] as [string, string]];
	});
}

/** The text form: the prefix, the command's first text name and the values in order. */
async function textCall(
	ctx: Ctx,
	cmd: Command,
	values: [string, string][],
): Promise<Text> {
	const prefix = ctx.guild ? await ctx.guild.settings.loadPrefix() : "";
	const name = cmd.textNames[0] ?? cmd.name;
	return code(
		[beforeCommand(prefix) + name, ...values.map(([, v]) => v)].join(" "),
	);
}

/** A call to `cmd` with `args`, as the reader would type it. */
export async function callOf(
	ctx: Ctx,
	cmd: Command,
	args: CallArgs = {},
): Promise<Text> {
	const values = inOrder(cmd, args);
	const slash = cmd.slashPath;
	const text = cmd.textNames.length > 0;
	if (slash === undefined || (text && ctx.surface === "text"))
		return await textCall(ctx, cmd, values);
	const mention = slashMention(slash.join(" "));
	// an argument only the text form has isn't an option
	const options = values.filter(([n]) => !ownGet(cmd.args, n)?.textOnly);
	if (!options.length) return mention;
	return md`${mention} ${code(options.map(([n, v]) => `${n}:${v}`).join(" "))}`;
}

/**
 * The usage error a command answers when it finds its own arguments wrong (its parser
 * accepted them): `reason`, then the usage, an example and its help link, as for
 * arguments that don't parse.
 */
export async function usageFail(
	ctx: Ctx,
	cmd: Command,
	reason: string,
): Promise<Response> {
	const prefix = ctx.guild ? await ctx.guild.settings.loadPrefix() : "";
	return fail(
		raw(
			usageErrorText(cmd, new ArgError(undefined, reason), ctx.docs, {
				slash: ctx.surface !== "text",
				prefix,
			}),
		),
	);
}
