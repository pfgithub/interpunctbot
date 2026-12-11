// Texts a member stores for the bot to send later (welcome and goodbye messages,
// pinbottom): they may ping only what their setter could have pinged, decided when they
// are set (src/lib/mentions.ts) and stored with the text.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	mentionsSetterCanSend,
	type AllowedMentions,
} from "../../lib/mentions";
import type { Ctx } from "./context";
import { Text } from "./markup";

/** Whether the ctx's user has Mention Everyone in the server (outside servers: no). */
export function hasMentionEveryone(ctx: Ctx): boolean {
	const guild = ctx.guild;
	if (!guild) return false;
	const perms = ctx.guilds.guildPermissions(
		guild.id,
		ctx.user.id,
		ctx.user.roles,
	);
	return perms !== undefined && (perms & P.MentionEveryone) !== 0n;
}

/**
 * What `text` may ping when the bot sends it later: with Mention Everyone, everything it
 * mentions; without, the users it mentions and the mentionable roles.
 */
export function setterMentions(ctx: Ctx, text: string): AllowedMentions {
	const guildId = ctx.guild?.id;
	return mentionsSetterCanSend(text, {
		permissions: { has: () => hasMentionEveryone(ctx) },
		guild: {
			roles: {
				cache: {
					get: (id) =>
						guildId === undefined
							? undefined
							: ctx.guilds.role(guildId, id),
				},
			},
		},
	});
}

/** `markdown` sent with stored mentions (src/lib/mentions.ts's shape). */
export function textWithMentions(
	markdown: string,
	mentions: AllowedMentions,
): Text {
	return new Text(markdown, {
		users: mentions.users,
		roles: mentions.roles,
		everyone: mentions.parse.includes("everyone"),
	});
}
