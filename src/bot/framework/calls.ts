// A call to a command, with arguments, named as plans/ux-style.md rule 13 has it
// (naming.ts nameCommand): the slash mention then its options as `name:value`, else the
// text form with the server's prefix. Messages that tell someone what to type next use
// this, so a renamed command or argument changes them too.

import { ownGet } from "../../lib/safekeys";
import type { Command } from "./command";
import type { Ctx } from "./context";
import { ArgError } from "./args";
import { usageErrorText } from "./docs";
import { raw, type Text } from "./message";
import { fail, type Response } from "./response";
import { loadCommandPrefix, nameCommand } from "./naming";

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

/** A call to `cmd` with `args`, named as `nameCommand` does. */
export async function callOf(
	ctx: Ctx,
	cmd: Command,
	args: CallArgs = {},
): Promise<Text> {
	const values = inOrder(cmd, args);
	return await nameCommand(ctx, {
		slash: cmd.slashPath?.join(" "),
		text: cmd.textNames[0] ?? (cmd.slashPath ? undefined : cmd.name),
		values: values.map(([, v]) => v),
		// an argument only the text form has isn't an option
		options: values.filter(([n]) => !ownGet(cmd.args, n)?.textOnly),
	});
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
	const prefix = await loadCommandPrefix(ctx);
	return fail(
		raw(
			usageErrorText(cmd, new ArgError(undefined, reason), ctx.docs, {
				slash: ctx.surface !== "text",
				prefix,
			}),
		),
	);
}
