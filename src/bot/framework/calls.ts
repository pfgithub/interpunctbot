// A command's own usage error. Naming a call to a command (callOf) is in naming.ts:
// this file needs the argument parser and the docs, which naming.ts must not import
// (requires.ts names commands, and docs.ts imports requires.ts).

import type { Command } from "./command";
import type { Ctx } from "./context";
import { ArgError } from "./args";
import { usageErrorText } from "./docs";
import { raw } from "./message";
import { fail, type Response } from "./response";
import { loadCommandPrefix } from "./naming";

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
			usageErrorText(cmd, new ArgError(reason), ctx.docs, {
				slash: ctx.surface !== "text",
				prefix,
			}),
		),
	);
}
