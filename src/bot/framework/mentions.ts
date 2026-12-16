// Texts a member stores for the bot to send later (welcome and goodbye messages,
// pinbottom, the ticket texts): the mentions their setter couldn't make are taken out
// (withoutUnsendable), and they may ping only what their setter could have pinged, decided
// when they are set (setterMentions, src/lib/allowed-mentions.ts) and stored with the text.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	everyonePings,
	mentionsSetterCanSend,
	type AllowedMentions,
} from "../../lib/allowed-mentions";
import type { Ctx } from "./context";
import { mergePings, Text } from "./markup";
import type { MarkdownLike } from "./i18n";
import { stripMentions } from "../../lib/text";
import type { GuildId, RoleId } from "../../lib/snowflake";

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
		mentionEveryone: hasMentionEveryone(ctx),
		isMentionable: (id) =>
			guildId !== undefined &&
			// an id from a role mention in the text
			ctx.guilds.role(guildId, id as RoleId)?.mentionable === true,
	});
}

/**
 * What a stored text whose mentions weren't stored with it (set before they were) may ping:
 * as if its setter had no Mention Everyone, the users it mentions and the roles anyone may
 * mention now; never @everyone or @here.
 */
export function olderTextMentions(
	ctx: Pick<Ctx, "guilds">,
	guildId: GuildId,
	text: string,
): AllowedMentions {
	return mentionsSetterCanSend(text, {
		mentionEveryone: false,
		isMentionable: (id) =>
			ctx.guilds.role(guildId, id as RoleId)?.mentionable === true,
	});
}

/**
 * `text` without the mentions the ctx's user can't make, and whether any were taken out:
 * "all" takes out every mention, "everyone" only @everyone and @here. A user with Mention
 * Everyone keeps them all.
 */
export function withoutUnsendable(
	ctx: Ctx,
	text: string,
	which: "all" | "everyone",
): { text: string; removed: boolean } {
	if (hasMentionEveryone(ctx)) return { text, removed: false };
	const out =
		which === "all"
			? stripMentions(text)
			: text.replace(everyonePings(), "$1");
	return { text: out, removed: out !== text };
}

/**
 * `text` sent with stored mentions (src/lib/allowed-mentions.ts's shape) as well as its own:
 * a server's stored markdown, or a Text from a catalog with it in.
 */
export function textWithMentions(
	text: MarkdownLike,
	mentions: AllowedMentions,
): Text {
	const stored = {
		users: mentions.users,
		roles: mentions.roles,
		everyone: mentions.parse.includes("everyone"),
	};
	return typeof text === "string"
		? new Text(text, stored)
		: new Text(text.markdown, mergePings(text.pings, stored));
}
