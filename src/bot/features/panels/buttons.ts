// The buttons panels and grantrolebtn post (their messages live for years, so the
// custom_ids keep their format), and the confirmation buttons the old code posted.

import { discordErrorCode } from "../../../lib/discord-errors";
import {
	canManageRole,
	emoji,
	fail,
	noAnswer,
	raw,
	reply,
	route,
	update,
	type GuildCtx,
} from "../../framework";
import { everyoneRole, type RoleId, type UserId } from "../../../lib/snowflake";

const SNOWFLAKE = /^\d{1,20}$/;

function parseGrantRole([role, sender, ...rest]: string[]):
	{ role: RoleId; sender: UserId | undefined } | undefined {
	if (rest.length || role === undefined || !SNOWFLAKE.test(role))
		return undefined;
	if (sender !== undefined && !SNOWFLAKE.test(sender)) return undefined;
	return { role: role as RoleId, sender: sender as UserId | undefined };
}

/** The role a posted GRANTROLE button gives; undefined for any other custom_id. */
export function grantedRole(customId: string): RoleId | undefined {
	const [prefix, ...parts] = customId.split("|");
	return prefix === grantRole.prefix
		? parseGrantRole(parts)?.role
		: undefined;
}

/**
 * `GRANTROLE|<role>|<sender>`: gives the presser the role, or takes it away if they have
 * it, while the member who posted the button may still give it, and the bot can. Buttons
 * posted before the sender was stored (`GRANTROLE|<role>`) check only that the role is
 * this server's; Discord refuses what the bot can't give.
 */
export const grantRole = route({
	prefix: "GRANTROLE",
	parse: parseGrantRole,
	requires: { guild: true },
	async handle(ctx, { role, sender }) {
		const guildId = ctx.guild.id;
		const adding = !ctx.user.roles.includes(role);
		const answer = (text: string) =>
			reply(raw(text), { visibility: "private" });
		const failed = answer(
			emoji("error") +
				" There was an error " +
				(adding ? "giving you" : "removing") +
				" the role <@&" +
				role +
				">",
		);
		// a role of this server only, never @everyone
		if (role === everyoneRole(guildId) || !ctx.guilds.role(guildId, role))
			return failed;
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
		// says what the member has now, and how to undo it
		return answer(
			adding
				? `You have <@&${role}> now. Press the button again to take it off.`
				: `Took <@&${role}> off. Press the button again to get it back.`,
		);
	},
});

/**
 * Why a button posted by `sender` can't give `role` now: they left, or may no longer give
 * it (Manage Roles, and the role at or below their highest), or the bot can't.
 */
async function senderRefusal(
	ctx: GuildCtx,
	role: RoleId,
	sender: UserId,
): Promise<string | undefined> {
	const cant = `${emoji("error")} This button can't give <@&${role}> any more:`;
	const member = await ctx.discord.member(ctx.guild.id, sender);
	if (!member) return `${cant} the member who posted it has left the server.`;
	const asSender = { ...ctx, user: { id: sender, roles: member.roles } };
	if (canManageRole(asSender, role, "runner") !== true)
		return `${cant} the member who posted it can no longer give that role.`;
	if (canManageRole(ctx, role, "bot") !== true)
		return `${emoji("error")} I can't give <@&${role}>: I need Manage Roles, and my highest role must be above it.`;
	return undefined;
}

/** Why a panel's role button can't give its role here (on posted previews' custom_ids). */
const ROLE_PROBLEMS = ["missing", "runner", "bot"] as const;
export type RoleProblem = (typeof ROLE_PROBLEMS)[number];

/** `role`: how to show the role, `<@&id>` (and its name when known) */
export function roleProblemText(problem: RoleProblem, role: string): string {
	switch (problem) {
		case "missing":
			return `Role ${role} does not exist on this server.`;
		case "runner":
			return `You do not have permission to give people ${role}. You must have permission to Manage Roles and your highest role must be higher than the role you are trying to give.`;
		case "bot":
			return `I do not have permission to give people ${role}. I must have permission to Manage Roles and my highest role must be higher than the role I am trying to give.`;
	}
}

/**
 * `ERROR_PERMS|<problem>|<role>`: a role button in a panel's preview whose role can't be
 * given; pressing it says why. Previews before the problem was stored had a bare
 * `ERROR_PERMS`.
 */
export const roleError = route({
	prefix: "ERROR_PERMS",
	// a bare ERROR_PERMS (an older preview) knows no problem
	parse([tag, role, ...rest]):
		| { problem: RoleProblem; role: string }
		| { problem?: undefined }
		| undefined {
		if (tag === undefined) return {};
		const problem = ROLE_PROBLEMS.find((p) => p === tag);
		if (rest.length || !problem || !role || !SNOWFLAKE.test(role))
			return undefined;
		return { problem, role };
	},
	handle: (_ctx, known) =>
		fail(
			raw(
				known.problem
					? roleProblemText(known.problem, `<@&${known.role}>`)
					: "This button can't give its role here: the role doesn't exist, or you or I can't give it.",
			),
		),
});

/** `NONE`: a button that does nothing; the press is acknowledged and nothing changes */
export const inertButton = route({
	prefix: "NONE",
	parse: () => ({}),
	handle: () => noAnswer,
});

/** `UNSUPPORTED`: a panel button whose action inter·punct can't do. */
export const unsupported = route({
	prefix: "UNSUPPORTED",
	parse: () => ({}),
	handle: () => fail("This button doesn't do anything yet."),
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
