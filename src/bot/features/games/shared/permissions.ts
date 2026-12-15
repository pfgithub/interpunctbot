// The games' refusal when the bot lacks a permission in the channel, with the game's help
// page.

import { hasPermissions } from "../../../../lib/permissions";
import {
	docsUrl,
	fail,
	raw,
	type Ctx,
	type Response,
} from "../../../framework";

/**
 * "I need permission to `<permission>` here to <toDo>", when the bot lacks `flag` in the
 * channel (only in a server, where the bot's permissions are known); undefined if it has it.
 */
export function missingPermission(
	ctx: Ctx,
	need: { flag: bigint; permission: string; toDo: string; helpPath: string },
): Response | undefined {
	const perms = ctx.guild
		? ctx.guilds.botPermissionsFor(ctx.channelId)
		: undefined;
	if (hasPermissions(perms, need.flag) !== false) return undefined;
	return fail(
		raw(
			`I need permission to \`${need.permission}\` here to ${need.toDo}\n> ${docsUrl(need.helpPath)}`,
		),
	);
}
