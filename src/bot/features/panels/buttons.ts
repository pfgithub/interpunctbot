// The buttons panels and grantrolebtn post (their messages live for years, so the
// custom_ids keep their format), and the confirmation buttons the old code posted. A
// panel whose members pick one of its roles marks its role buttons with ONE_ROLE: pressing
// one takes off the roles of the message's other role buttons.

import { discordErrorCode } from "../../../lib/discord-errors";
import {
	emojiText,
	canManageRole,
	type FetchedButton,
	fail,
	mention,
	reply,
	route,
	Text,
	update,
	type Catalog,
	type GuildCtx,
} from "../../framework";
import {
	everyoneRole,
	isSnowflake,
	type RoleId,
	type UserId,
} from "../../../lib/snowflake";

/** A role's mention, which pings nobody. */
const roleMention = (role: string): Text => mention({ role, ping: false });

/** The custom_id part that marks a panel whose members pick one of its roles. */
export const ONE_ROLE = "1";

type GrantRole = { role: RoleId; sender: UserId | undefined; one: boolean };

function parseGrantRole([role, sender, ...rest]: string[]):
	GrantRole | undefined {
	if (!isSnowflake(role)) return undefined;
	if (sender !== undefined && !isSnowflake(sender)) return undefined;
	const one = rest.length === 1 && rest[0] === ONE_ROLE;
	if (rest.length && !one) return undefined;
	return { role: role as RoleId, sender: sender as UserId | undefined, one };
}

/** What a posted GRANTROLE button gives, and how; undefined for any other custom_id. */
export function grantedRole(customId: string): GrantRole | undefined {
	const [prefix, ...parts] = customId.split("|");
	return prefix === grantRole.prefix ? parseGrantRole(parts) : undefined;
}

/** A message's role buttons (GRANTROLE): each one's role, label and emoji, once per role. */
export function panelRoles(
	buttons: readonly (readonly FetchedButton[])[],
): { role: RoleId; label?: string; emoji?: string }[] {
	const out = new Map<
		RoleId,
		{ role: RoleId; label?: string; emoji?: string }
	>();
	for (const b of buttons.flat()) {
		const role = b.customId && grantedRole(b.customId)?.role;
		if (role && !out.has(role))
			out.set(role, {
				role,
				...(b.label ? { label: b.label } : {}),
				...(b.emoji ? { emoji: b.emoji } : {}),
			});
	}
	return [...out.values()];
}

/**
 * `GRANTROLE|<role>|<sender>`: gives the presser the role, or takes it away if they have
 * it, while the member who posted the button may still give it, and the bot can. Buttons
 * posted before the sender was stored (`GRANTROLE|<role>`) check only that the role is
 * this server's; Discord refuses what the bot can't give. `GRANTROLE|<role>|<sender>|1`
 * (ONE_ROLE): giving it takes off the roles of the message's other role buttons.
 */
export const grantRole = route({
	prefix: "GRANTROLE",
	parse: parseGrantRole,
	requires: { guild: true },
	async handle(ctx, { role, sender, one }) {
		const guildId = ctx.guild.id;
		const adding = !ctx.user.roles.includes(role);
		const b = ctx.t.panels.buttons;
		const answer = (text: Text) => reply(text, { visibility: "private" });
		const failed = answer(
			(adding ? b.errorGiving : b.errorRemoving)(
				emojiText("error"),
				roleMention(role),
			),
		);
		// a role of this server only, never @everyone
		if (role === everyoneRole(guildId) || !ctx.guilds.role(guildId, role))
			return failed;
		// the message's other roles the presser has, which giving this one takes off
		const others =
			adding && one
				? panelRoles(ctx.message?.buttons ?? [])
						.map((r) => r.role)
						.filter((r) => r !== role && ctx.user.roles.includes(r))
				: [];
		if (sender !== undefined)
			for (const r of [role, ...others]) {
				const refused = await senderRefusal(ctx, r, sender);
				if (refused) return answer(refused);
			}
		try {
			if (adding) await ctx.discord.addRole(guildId, ctx.user.id, role);
			else await ctx.discord.removeRole(guildId, ctx.user.id, role);
			for (const r of others)
				await ctx.discord.removeRole(guildId, ctx.user.id, r);
		} catch (e) {
			// Discord refused (the bot can't give it any more): say so; anything else is ours
			if (discordErrorCode(e) === undefined) throw e;
			return failed;
		}
		// says what the member has now, and how to undo it
		if (others.length)
			return answer(
				b.gaveInstead(
					roleMention(role),
					ctx.t.framework.format.listText(
						others.map(roleMention),
						"and",
					),
				),
			);
		return answer(
			adding ? b.gave(roleMention(role)) : b.tookOff(roleMention(role)),
		);
	},
});

/**
 * Why a button posted by `sender` can't give `role` now: they left, or may no longer give
 * it (Manage Roles, and the role at or below their highest), or the bot can't.
 */
export async function senderRefusal(
	ctx: GuildCtx,
	role: RoleId,
	sender: UserId,
): Promise<Text | undefined> {
	const b = ctx.t.panels.buttons;
	const icon = emojiText("error");
	const member = await ctx.discord.member(ctx.guild.id, sender);
	if (!member) return b.senderLeft(icon, roleMention(role));
	const asSender = { ...ctx, user: { id: sender, roles: member.roles } };
	if (canManageRole(asSender, role, "runner") !== true)
		return b.senderCant(icon, roleMention(role));
	if (canManageRole(ctx, role, "bot") !== true)
		return b.botCant(icon, roleMention(role));
	return undefined;
}

/** Why a panel's role button can't give its role here (on posted previews' custom_ids). */
const ROLE_PROBLEMS = ["missing", "runner", "bot"] as const;
export type RoleProblem = (typeof ROLE_PROBLEMS)[number];

/** `role`: how to show the role, its mention (and its name when known) */
export function roleProblemText(
	t: Catalog,
	problem: RoleProblem,
	role: Text,
): Text {
	return t.panels.buttons[problem](role);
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
		if (rest.length || !problem || !isSnowflake(role)) return undefined;
		return { problem, role };
	},
	handle: (ctx, known) =>
		fail(
			known.problem
				? roleProblemText(ctx.t, known.problem, roleMention(known.role))
				: ctx.t.panels.buttons.cantGiveHere,
		),
});

/** `UNSUPPORTED`: a panel button whose action inter·punct can't do. */
export const unsupported = route({
	prefix: "UNSUPPORTED",
	parse: () => ({}),
	handle: (ctx) => fail(ctx.t.panels.buttons.unsupported),
});

/**
 * `CONFIRM|…`: the old yes/no buttons (`ticket disable` and the panel editor asked with
 * them). Their answers were kept in memory, so every one posted has expired.
 */
export const expiredConfirm = route({
	prefix: "CONFIRM",
	parse: () => ({}),
	handle: (ctx) => update({ text: ctx.t.panels.buttons.expired, rows: [] }),
});
