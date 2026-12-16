// What /test and /diagnose say about the channel they're used in: the permissions
// inter·punct has there that its commands need, and the ones it lacks.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { hasPermissions } from "../../../lib/permissions";
import type { Ctx } from "../../framework";

/** The permissions commands need in a channel, and what each is for. */
const NEEDED: readonly [bigint, string, string][] = [
	[P.SendMessages, "Send Messages", "to answer text commands"],
	[P.EmbedLinks, "Embed Links", "for link previews and some replies"],
	[P.AddReactions, "Add Reactions", "for games and tickets' reactions"],
	[P.ReadMessageHistory, "Read Message History", "to reply to messages"],
	[P.ManageMessages, "Manage Messages", "for autodelete and purge"],
];

/**
 * What inter·punct lacks in the ctx's channel, as a line of markdown, "" when it has every
 * permission; undefined outside a server, or when the channel's permissions aren't known.
 */
export function channelCheck(
	ctx: Pick<Ctx, "guild" | "guilds" | "channelId">,
): string | undefined {
	if (!ctx.guild) return undefined;
	const perms = ctx.guilds.botPermissionsFor(ctx.channelId);
	if (perms === undefined) return undefined;
	const missing = NEEDED.filter(
		([flag]) => hasPermissions(perms, flag) === false,
	);
	if (!missing.length) return "";
	return (
		"In this channel I don't have:\n" +
		missing.map(([, name, why]) => `- **${name}**, ${why}`).join("\n") +
		"\n-# Give them to my role in Server Settings → Roles, or in this channel's permissions."
	);
}
