// Autoban on join: a member who joins with one of the server's words in their name is
// banned, if the bot can. In the channel the panel chose, it says so, with Unban for a
// name that matched by mistake; or that it couldn't ban them, and why.

import { hasPermissions } from "../../../lib/permissions";
import {
	ACCENT,
	button,
	container,
	fail,
	layout,
	mention,
	route,
	row,
	textBlock,
	update,
	type BackgroundCtx,
	type Catalog,
	type GuildLookup,
	type InServer,
	type MemberAddPayload,
	type Text,
} from "../../framework";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { loadAutoban } from "./storage";
import { shownName } from "../../../lib/shown-name";
import {
	snowflakeTime,
	type GuildId,
	type UserId,
} from "../../../lib/snowflake";

const log = logger("autoban");

/** Whether the bot has Ban Members on the server (undefined: it can't tell). */
export function botCanBan(
	guilds: GuildLookup,
	guildId: GuildId,
): boolean | undefined {
	return hasPermissions(guilds.botGuildPermissions(guildId), P.BanMembers);
}

/** "“free nitro” and “discord.gg”" */
const quoted = (t: Catalog, words: string[]): Text =>
	listOfTexts(
		t,
		words.map((w) => t.autoban.join.quoted(w)),
	);

/** Texts as a list ("a, b, and c"), in the locale's words. */
function listOfTexts(t: Catalog, texts: readonly Text[]): Text {
	return t.framework.format.listText(texts, "and");
}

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
	// posted for everyone: the server's locale
	const t = ctx.guildT;
	const who = t.autoban.join.who(
		name,
		mention({ user: userId, ping: false }),
	);
	const why =
		ctx.guilds.botOutranks(guildId, userId, member.roles) !== true
			? t.autoban.join.notAbove
			: botCanBan(ctx.guilds, guildId) !== true
				? t.autoban.join.noBanMembers
				: undefined;
	let banned = false;
	if (why === undefined)
		banned = await ctx.discord
			.ban(guildId, userId, t.autoban.join.banReason(found))
			.then(
				() => true,
				(e: unknown) => {
					log.warn("ban failed", { err: e });
					return false;
				},
			);
	if (!channel) return;
	// a new account is a likelier spam account: the moderators see its age
	const age = textBlock(
		t.autoban.join.accountAge(Math.floor(snowflakeTime(userId) / 1000)),
	);
	const notice = banned
		? layout([
				container({ accent: ACCENT.danger }, [
					textBlock(t.autoban.join.banned(who, quoted(t, found))),
					age,
					row(
						button({
							label: t.autoban.join.unban,
							style: "secondary",
							customId: unbanRoute.id(userId),
						}),
					),
				]),
			])
		: layout([
				container({ accent: ACCENT.warning }, [
					textBlock(
						t.autoban.join.couldNotBan(
							who,
							quoted(t, found),
							why ?? t.autoban.join.refused,
						),
					),
					age,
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
				ctx.guildT.framework.format.auditReason(
					ctx.guildT.autoban.join.unbanned,
					{
						id: ctx.user.id,
						name: ctx.user.displayName ?? ctx.user.name,
					},
				),
			);
		} catch (e) {
			log.warn("unban failed", { err: e });
			return fail(ctx.t.autoban.join.unbanFailed);
		}
		// the notice is posted for everyone: the server's locale
		const text = ctx.guildT.autoban.join.unbannedBy(
			mention({ user: ctx.user.id, ping: false }),
			mention({ user, ping: false }),
		);
		return update(
			layout([container({ accent: ACCENT.off }, [textBlock(text)])]),
		);
	},
});
