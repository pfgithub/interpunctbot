// The buttons panels and grantrolebtn post (their messages live for years, so the
// custom_ids keep their format), and the confirmation buttons the old code posted.

import { discordErrorCode } from "../../../fancy/lib/report_error";
import {
	canManageRole,
	raw,
	reply,
	route,
	update,
	type Ctx,
} from "../../framework";

const SNOWFLAKE = /^\d{1,20}$/;

/**
 * `GRANTROLE|<role>|<sender>`: gives the presser the role, or takes it away if they have
 * it, while the member who posted the button may still give it, and the bot can. Buttons
 * posted before the sender was stored (`GRANTROLE|<role>`) check only that the role is
 * this server's; Discord refuses what the bot can't give.
 */
export const grantRole = route({
	prefix: "GRANTROLE",
	parse([role, sender, ...rest]) {
		if (rest.length || role === undefined || !SNOWFLAKE.test(role))
			return undefined;
		if (sender !== undefined && !SNOWFLAKE.test(sender)) return undefined;
		return { role, sender };
	},
	requires: { guild: true },
	async handle(ctx, { role, sender }) {
		const guildId = ctx.guild!.id;
		const adding = !ctx.user.roles.includes(role);
		const answer = (text: string) =>
			reply(raw(text), { visibility: "private" });
		const failed = answer(
			"<:failure:508841130503438356> There was an error " +
				(adding ? "giving you" : "removing") +
				" the role <@&" +
				role +
				">",
		);
		// a role of this server only, never @everyone
		if (role === guildId || !ctx.guilds.role(guildId, role)) return failed;
		if (sender !== undefined) {
			const refused = await senderRefusal(ctx, role, sender);
			if (refused) return answer(refused);
		}
		try {
			if (adding) await ctx.discord.addRole(guildId, ctx.user.id, role);
			else await ctx.discord.removeRole(guildId, ctx.user.id, role);
		} catch (e) {
			// Discord refused (the bot can't give it any more): say so; anything else is ours
			if (discordErrorCode(e) === undefined) throw e;
			return failed;
		}
		return answer(
			(adding
				? "<:success:508840840416854026> Given"
				: "<:info:508842207089000468> Removed") +
				" role <@&" +
				role +
				">. Press the button again to undo.",
		);
	},
});

/**
 * Why a button posted by `sender` can't give `role` now: they left, or may no longer give
 * it (Manage Roles, and the role at or below their highest), or the bot can't.
 */
async function senderRefusal(
	ctx: Ctx,
	role: string,
	sender: string,
): Promise<string | undefined> {
	const cant = `<:failure:508841130503438356> This button can't give <@&${role}> any more:`;
	const member = await ctx.discord.member(ctx.guild!.id, sender);
	if (!member) return `${cant} the member who posted it has left the server.`;
	const asSender = { ...ctx, user: { id: sender, roles: member.roles } };
	if (canManageRole(asSender, role, "runner") !== true)
		return `${cant} the member who posted it can no longer give that role.`;
	if (canManageRole(ctx, role, "bot") !== true)
		return `<:failure:508841130503438356> I can't give <@&${role}>: I need Manage Roles, and my highest role must be above it.`;
	return undefined;
}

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
