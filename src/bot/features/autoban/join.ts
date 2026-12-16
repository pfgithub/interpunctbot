// Autoban on join: a member who joins with one of the server's words in their name is
// banned, if the bot can. In the channel the panel chose, it says so, with Unban for a
// name that matched by mistake; or that it couldn't ban them, and why.

import { hasPermissions } from "../../../lib/permissions";
import {
	ACCENT,
	button,
	container,
	escapeMarkdown,
	fail,
	layout,
	markup,
	mention,
	raw,
	route,
	row,
	textBlock,
	update,
	type BackgroundCtx,
	type GuildLookup,
	type InServer,
	type MemberAddPayload,
} from "../../framework";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { loadAutoban } from "./storage";
import { shownName } from "../../../lib/shown-name";
import { humanList } from "../../../lib/text";
import type { GuildId, UserId } from "../../../lib/snowflake";

const log = logger("autoban");

/** Whether the bot has Ban Members on the server (undefined: it can't tell). */
export function botCanBan(
	guilds: GuildLookup,
	guildId: GuildId,
): boolean | undefined {
	return hasPermissions(guilds.botGuildPermissions(guildId), P.BanMembers);
}

/** "“free nitro” and “discord.gg”" */
const quoted = (words: string[]) =>
	humanList(
		words.map((w) => `“${escapeMarkdown(w)}”`),
		"and",
	);

/**
 * The member-add hook: bans a member who joined with one of the server's words in their
 * name, and says so in the autoban channel, if there is one. If the bot can't ban them (it
 * doesn't outrank them or lacks Ban Members) it says that instead.
 */
export async function autobanOnJoin(
	member: MemberAddPayload,
	ctx: BackgroundCtx,
): Promise<void> {
	const guildId = ctx.guild.id;
	const userId = member.user.id;
	// Discord's display name: nickname, else global name, else username
	const name = shownName({
		nick: member.nick,
		globalName: member.user.global_name,
		username: member.user.username,
	});
	const { words, channel } = await loadAutoban(guildId);
	const found = words.filter((word) =>
		name.toLowerCase().includes(word.toLowerCase()),
	);
	if (found.length === 0) return;
	const who = `**${escapeMarkdown(name)}** (<@${userId}>)`;
	const why =
		ctx.guilds.botOutranks(guildId, userId, member.roles) !== true
			? "my highest role isn't above theirs"
			: botCanBan(ctx.guilds, guildId) !== true
				? "I don't have **Ban Members**"
				: undefined;
	let banned = false;
	if (why === undefined)
		banned = await ctx.discord
			.ban(
				guildId,
				userId,
				`Name contains disallowed words: ${found.join(", ")}`,
			)
			.then(
				() => true,
				(e: unknown) => {
					log.warn("ban failed", { err: e });
					return false;
				},
			);
	if (!channel) return;
	const notice = banned
		? layout([
				container({ accent: ACCENT.danger }, [
					textBlock(
						raw(
							`🚫 I banned ${who} when they joined: their name has ${quoted(found)}.`,
						),
					),
					row(
						button({
							label: "Unban",
							style: "secondary",
							customId: unbanRoute.id(userId),
						}),
					),
				]),
			])
		: layout([
				container({ accent: ACCENT.warning }, [
					textBlock(
						raw(
							`⚠️ ${who} joined with ${quoted(found)} in their name, but I couldn't ban them: ${why ?? "Discord refused"}. A moderator can ban them from their profile.`,
						),
					),
				]),
			]);
	// the ban happened all the same: a channel the bot can't post in only loses the notice
	await ctx.discord
		.send(channel, notice)
		.catch((e: unknown) =>
			log.warn("the autoban notice wasn't posted", { err: e }),
		);
}

const unbanning: InServer = {
	guild: true,
	runner: ["ban_members"],
	bot: { guildWide: true, perms: ["ban_members"] },
};

/** Unban on a ban's notice (`AUTOBAN_UNBAN|<user>`): lifts the ban, and the notice says who did. */
export const unbanRoute = route<{ user: UserId }, InServer>({
	prefix: "AUTOBAN_UNBAN",
	requires: unbanning,
	// the user id the bot put in its own custom_id
	parse: ([user]) => (user ? { user: user as UserId } : undefined),
	async handle(ctx, { user }) {
		try {
			await ctx.discord.unban(
				ctx.guild.id,
				user,
				`Unbanned by ${ctx.user.displayName ?? ctx.user.name} (${ctx.user.id})`,
			);
		} catch (e) {
			log.warn("unban failed", { err: e });
			return fail("I couldn't unban them: they may be unbanned already.");
		}
		const text = markup`${mention({ user: ctx.user.id, ping: false })} unbanned ${mention({ user, ping: false })}. They can join again with an invite.`;
		return update(
			layout([container({ accent: ACCENT.off }, [textBlock(text)])]),
		);
	},
});
