// A menu of the server's custom emojis, as the rank and role-button pages have one: the
// first emojis the server has, and a "No emoji" option.

import type { GuildCtx } from "./context";
import { MAX_SELECT_OPTIONS } from "./limits";

/** A server emoji as a menu lists it and a page shows it. */
export type MenuEmoji = { id: string; name: string; animated?: boolean };

/** The emojis an emoji menu holds: Discord's 25 options, less "No emoji". */
export const MAX_MENU_EMOJIS = MAX_SELECT_OPTIONS - 1;

/** A menu's value for its "No …" option ("No emoji", "No time"). */
export const NONE = "none";

/** The server's custom emojis, as many as an emoji menu holds. */
export function serverEmojis(ctx: GuildCtx): MenuEmoji[] {
	return ctx.guilds
		.emojis(ctx.guild.id)
		.slice(0, MAX_MENU_EMOJIS)
		.map((e) => ({
			id: e.id,
			name: e.name,
			...(e.animated ? { animated: true } : {}),
		}));
}

/**
 * A name as an emoji's and a role's are matched: "SUB-10" and "sub10" match, as do
 * "Minecraft" and "minecraft" (lower case, letters and digits only).
 */
export function bareName(name: string): string {
	return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}
