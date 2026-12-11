// The buttons panels and grantrolebtn post (their messages live for years, so the
// custom_ids keep their format), and the confirmation buttons the old code posted.

import { discordErrorCode } from "../../../fancy/lib/report_error";
import { raw, reply, route, update } from "../../framework";

const SNOWFLAKE = /^\d{1,20}$/;

/** `GRANTROLE|<role>`: gives the presser the role, or takes it away if they have it. */
export const grantRole = route({
	prefix: "GRANTROLE",
	parse: ([role]) =>
		role !== undefined && SNOWFLAKE.test(role) ? { role } : undefined,
	requires: { guild: true },
	async handle(ctx, { role }) {
		const guildId = ctx.guild!.id;
		const adding = !ctx.user.roles.includes(role);
		const failed = raw(
			"<:failure:508841130503438356> There was an error " +
				(adding ? "giving you" : "removing") +
				" the role <@&" +
				role +
				">",
		);
		// a role of this server only, never @everyone
		if (role === guildId || !ctx.guilds.role(guildId, role))
			return reply(failed, { visibility: "private" });
		try {
			if (adding) await ctx.discord.addRole(guildId, ctx.user.id, role);
			else await ctx.discord.removeRole(guildId, ctx.user.id, role);
		} catch (e) {
			// Discord refused (the bot can't give it any more): say so; anything else is ours
			if (discordErrorCode(e) === undefined) throw e;
			return reply(failed, { visibility: "private" });
		}
		return reply(
			raw(
				(adding
					? "<:success:508840840416854026> Given"
					: "<:info:508842207089000468> Removed") +
					" role <@&" +
					role +
					">. Press the button again to undo.",
			),
			{ visibility: "private" },
		);
	},
});

/**
 * `CONFIRM|…`: the old yes/no buttons (`ticket disable` and the panel editor asked with
 * them). Their answers were kept in memory, so every one posted has expired.
 */
export const expiredConfirm = route({
	prefix: "CONFIRM",
	parse: () => ({}),
	handle: () =>
		update({ text: raw("This confirmation is no longer valid"), rows: [] }),
});
