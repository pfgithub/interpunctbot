// A command's own usage error: for arguments its parser accepted but the command finds
// wrong. Apart from naming.ts, which must not import the argument parser or the docs.

import type { Command } from "./command";
import type { Ctx } from "./context";
import { ArgError } from "./args/core";
import { usageErrorText } from "./docs/command-docs";
import type { LocalizedPlain } from "./i18n";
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
	reason: LocalizedPlain,
): Promise<Response> {
	const prefix = await loadCommandPrefix(ctx);
	const usage = usageErrorText(
		cmd,
		new ArgError({ message: reason }),
		ctx.docs,
		ctx.t,
		{ slash: ctx.surface !== "text", prefix },
	);
	return fail(usage.text, usage.buttons);
}
