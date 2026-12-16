// What /test and /diagnose say about the channel they're used in: the permissions
// inter·punct has there that its commands need, and the ones it lacks.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { hasPermissions } from "../../../lib/permissions";
import { joinText, type Catalog, type Ctx, type Text } from "../../framework";

/** The permissions commands need in a channel, and the line that says what each is for. */
const NEEDED: readonly [bigint, (t: Catalog) => Text][] = [
	[P.SendMessages, (t) => t.debug.channelCheck.sendMessages],
	[P.EmbedLinks, (t) => t.debug.channelCheck.embedLinks],
	[P.AddReactions, (t) => t.debug.channelCheck.addReactions],
	[P.ReadMessageHistory, (t) => t.debug.channelCheck.readMessageHistory],
	[P.ManageMessages, (t) => t.debug.channelCheck.manageMessages],
];

/**
 * What inter·punct lacks in the ctx's channel, as markdown; undefined when it has every
 * permission, outside a server, or when the channel's permissions aren't known.
 */
export function channelCheck(
	ctx: Pick<Ctx, "guild" | "guilds" | "channelId" | "t">,
): Text | undefined {
	if (!ctx.guild) return undefined;
	const perms = ctx.guilds.botPermissionsFor(ctx.channelId);
	if (perms === undefined) return undefined;
	const missing = NEEDED.filter(
		([flag]) => hasPermissions(perms, flag) === false,
	);
	if (!missing.length) return undefined;
	return ctx.t.debug.channelCheck.lacking(
		joinText(
			missing.map(([, line]) => line(ctx.t)),
			"\n",
		),
	);
}
