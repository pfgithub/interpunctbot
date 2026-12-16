// award: a certificate-style award for someone, padded by the name the server shows.

import type { GuildId, UserId } from "../../../lib/snowflake";
import { logger } from "../../../observability/log";
import {
	arg,
	command,
	docsUsage,
	escapeNoPings,
	mention,
	reply,
	userMarkdown,
	type Ctx,
	funOn,
} from "../../framework";
import { shownName } from "../../../lib/shown-name";

const log = logger("award");

/** The award's lines are padded so that the name and the award end near these columns. */
const NAME_COLUMN = 30;
const AWARD_COLUMN = 43;

/**
 * The name the server shows for someone: their nickname, display name or username; ""
 * if Discord can't say (the award is then padded as for an empty name).
 */
export async function awardeeName(
	ctx: Ctx,
	guildId: GuildId,
	userId: UserId,
): Promise<string> {
	try {
		const member = await ctx.discord.member(guildId, userId);
		if (member) return shownName({ nick: member.nick, ...member.user });
		return (await ctx.discord.user(userId))?.username ?? "";
	} catch (e) {
		// only the padding depends on it: a Discord outage doesn't stop the award
		log.warn("loading the name failed", { err: e });
		return "";
	}
}

export const award = command({
	name: "award",
	slash: false,
	docs: {
		path: "/help/fun/award",
		description: (t) => t.fun.award.description,
		examples: (t) => t.fun.award.examples,
	},
	args: {
		user: arg.user({ description: (t) => t.fun.award.user }),
		award: arg.words({ description: (t) => t.fun.award.award }),
	},
	requires: { ...funOn, guild: true },
	async run(ctx, { user, award: text }) {
		if (!text) return await docsUsage(ctx, "/help/fun/award");
		const name = await awardeeName(ctx, ctx.guild.id, user.id); // requires.guild
		return reply(
			ctx.t.fun.award.certificate(
				" ".repeat(Math.max(NAME_COLUMN - name.length, 0)),
				mention({ user: user.id, ping: false }),
				" ".repeat(Math.max(AWARD_COLUMN - text.length, 0)),
				// the member's text, escaped so it pings nobody
				userMarkdown(escapeNoPings(text)),
			),
		);
	},
});
