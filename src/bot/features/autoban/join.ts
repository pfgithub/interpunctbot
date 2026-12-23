// Autoban on join: a member who joins with one of the server's words in their name is
// banned, if the bot can. In the channel the panel chose, a card says so, with the member's
// avatar, Unban for a name that matched by mistake, and a ⋯ menu to remove the word that
// matched or open the autoban page; or that it couldn't ban them, and why, with a red Ban.
// After Unban the card stays, grey, with who unbanned them and when, and Ban again.
//
// The card's buttons carry what it shows (the name and the words, as far as they fit in a
// custom_id), so a press years later redraws the same card; a part that didn't fit is read
// again (the member's name from Discord, the words that match it now).

import { hasPermissions } from "../../../lib/permissions";
import {
	ACCENT,
	button,
	container,
	fail,
	layout,
	mention,
	openAreaButton,
	overflowMenu,
	reply,
	route,
	row,
	section,
	textBlock,
	thumbnail,
	update,
	type BackgroundCtx,
	type Catalog,
	type Ctx,
	type GuildLookup,
	type InServer,
	type MemberAddPayload,
	type MenuItem,
	type Text,
	type Layout,
	type Button,
	type PlainLike,
	type Route,
	type GuildCtx,
} from "../../framework";
import {
	MAX_CUSTOM_ID,
	MAX_LABEL,
	MAX_MENU_ITEMS,
} from "../../framework/limits";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { addAutobanWords, loadAutoban, removeAutobanWords } from "./storage";
import { shownName } from "../../../lib/shown-name";
import {
	snowflakeTime,
	type GuildId,
	type UserId,
} from "../../../lib/snowflake";
import { truncate } from "../../../lib/text";
import { autobanArea } from "./panel";

const log = logger("autoban");

/** Whether the bot has Ban Members on the server (undefined: it can't tell). */
export function botCanBan(
	guilds: GuildLookup,
	guildId: GuildId,
): boolean | undefined {
	return hasPermissions(guilds.botGuildPermissions(guildId), P.BanMembers);
}

/** The words of `words` that `name` contains, in any letter case. */
const matching = (words: readonly string[], name: string): string[] =>
	words.filter((word) => name.toLowerCase().includes(word.toLowerCase()));

/** "“free nitro” and “discord.gg”" */
const quoted = (t: Catalog, words: readonly string[]): Text =>
	t.framework.format.listText(
		words.map((w) => t.autoban.join.quoted(w)),
		"and",
	);

/** What a ban notice shows. */
type Notice = {
	user: UserId;
	/** their name when they joined */
	name: string;
	/** the words that matched (empty: unknown, from an old notice) */
	words: string[];
	/** their avatar's URL, if Discord gave one */
	avatar?: string;
	status:
		| { t: "banned"; by?: UserId; at?: number }
		| { t: "failed"; why: Text | PlainLike }
		| { t: "unbanned"; by: UserId; at: number };
};

/** A text in a custom_id part: `%`, `|` and `,` written as %25, %7C and %2C. */
const escape = (s: string): string =>
	s.replace(/%/g, "%25").replace(/\|/g, "%7C").replace(/,/g, "%2C");
const unescape = (s: string): string =>
	s.replace(/%7C/g, "|").replace(/%2C/g, ",").replace(/%25/g, "%");

/** Room for a custom_id's position prefix (`#zz#`), which the framework adds. */
const ID_ROOM = MAX_CUSTOM_ID - 4;

/**
 * A ban button's custom_id: `<PREFIX>|<user>|<name>|<word>,<word>`. The words come first in
 * importance: the name is dropped if it doesn't fit beside them, then the last words.
 */
function noticeId(r: { id(...parts: string[]): string }, n: Notice): string {
	const words = n.words.map(escape);
	const fits = (parts: string[]) => r.id(...parts).length <= ID_ROOM;
	for (const name of [escape(n.name), ""])
		for (let k = words.length; k >= 0; k--) {
			const parts = [n.user, name, words.slice(0, k).join(",")];
			if (fits(parts)) return r.id(...parts);
		}
	return r.id(n.user);
}

type Pressed = { user: UserId; name?: string; words: string[] };

/** A ban button's parts back; parts an old notice didn't have are left out. */
function parsePressed([user, name, words]: string[]): Pressed | undefined {
	if (!user) return undefined;
	return {
		user: user as UserId,
		...(name ? { name: unescape(name) } : {}),
		words: words ? words.split(",").map(unescape) : [],
	};
}

/** The pressed card's member: the parts the button didn't carry read again. */
async function pressedNotice(
	ctx: GuildCtx,
	p: Pressed,
): Promise<Omit<Notice, "status">> {
	const user = await ctx.discord.user(p.user).catch(() => undefined);
	const name = p.name ?? (user ? (user.globalName ?? user.username) : p.user);
	const words = p.words.length
		? p.words
		: matching((await loadAutoban(ctx.guild.id)).words, name);
	return {
		user: p.user,
		name,
		words,
		...(user?.avatarUrl ? { avatar: user.avatarUrl } : {}),
	};
}

const ACCENTS = {
	banned: ACCENT.danger,
	failed: ACCENT.warning,
	unbanned: ACCENT.off,
} as const;

/** The ⋯ menu: remove each matched word from autoban (as far as its id fits), and the page. */
function noticeMenu(t: Catalog, n: Notice) {
	const removable: MenuItem<never>[] = n.words
		.filter(
			(w) => removeWordRoute.id(escape(w)).length <= ID_ROOM && w.trim(),
		)
		.slice(0, MAX_MENU_ITEMS - 1)
		.map((w) => ({
			label: t.autoban.join.removeWord(truncate(w, MAX_LABEL - 30)),
			emoji: "➖",
			customId: removeWordRoute.id(escape(w)),
		}));
	return overflowMenu<never>(
		...(removable.length ? [{ items: removable }] : []),
		{
			items: [
				{
					label: t.autoban.join.settings,
					emoji: autobanArea.icon,
					customId: openAreaButton.id(autobanArea.tag),
				},
			],
		},
	);
}

/** A ban notice, in the server's locale: it is posted for everyone. */
function noticeView(t: Catalog, n: Notice): Layout {
	const j = t.autoban.join;
	const who = j.who(n.name, mention({ user: n.user, ping: false }));
	const words: Text | undefined = n.words.length
		? quoted(t, n.words)
		: undefined;
	const s = n.status;
	const main =
		s.t === "failed"
			? words
				? j.couldNotBan(who, words, s.why)
				: j.couldNotBanName(who, s.why)
			: s.t === "banned" && s.by
				? words
					? j.bannedLater(who, words)
					: j.bannedLaterName(who)
				: words
					? j.banned(who, words)
					: j.bannedName(who);
	// a new account is a likelier spam account: the moderators see its age
	const age = j.accountAge(Math.floor(snowflakeTime(n.user) / 1000), n.user);
	const texts = [main, age];
	const by =
		s.t === "unbanned"
			? j.unbannedBy(mention({ user: s.by, ping: false }), s.at)
			: s.t === "banned" && s.by && s.at !== undefined
				? j.bannedBy(mention({ user: s.by, ping: false }), s.at)
				: undefined;
	const action: Button<never> =
		s.t === "banned"
			? button({
					label: j.unban,
					style: "secondary",
					customId: noticeId(unbanRoute, n),
				})
			: button({
					label: s.t === "failed" ? j.ban : j.banAgain,
					style: "danger",
					customId: noticeId(banRoute, n),
				});
	return layout([
		container({ accent: ACCENTS[s.t] }, [
			n.avatar
				? section(texts, thumbnail(n.avatar, { description: j.avatar }))
				: textBlock(main),
			...(n.avatar ? [] : [textBlock(age)]),
			...(by ? [textBlock(by)] : []),
			row(action, noticeMenu(t, n)),
		]),
	]);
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
	const found = matching(words, name);
	if (found.length === 0) return;
	// posted for everyone: the server's locale
	const t = ctx.guildT;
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
	const avatar = (await ctx.discord.user(userId).catch(() => undefined))
		?.avatarUrl;
	const notice = noticeView(t, {
		user: userId,
		name,
		words: found,
		...(avatar ? { avatar } : {}),
		status: banned
			? { t: "banned" }
			: { t: "failed", why: why ?? t.autoban.join.refused },
	});
	// the ban happened all the same: a channel the bot can't post in only loses the notice
	await ctx.discord
		.send(channel, notice)
		.catch((e: unknown) =>
			log.warn("the autoban notice wasn't posted", { err: e }),
		);
}

const banning: InServer = {
	guild: true,
	runner: ["ban_members"],
	bot: { guildWide: true, perms: ["ban_members"] },
};

/** Who did it, for the audit log: "Unbanned by name (id)". */
const auditBy = (ctx: Ctx, what: PlainLike) =>
	ctx.guildT.framework.format.auditReason(what, {
		id: ctx.user.id,
		name: ctx.user.displayName ?? ctx.user.name,
	});

/**
 * Unban on a ban's notice (`AUTOBAN_UNBAN|<user>|<name>|<words>`; older notices have the
 * user alone): lifts the ban, and the card turns grey with who did it and Ban again.
 */
export const unbanRoute: Route<Pressed, InServer> = route<Pressed, InServer>({
	prefix: "AUTOBAN_UNBAN",
	requires: banning,
	parse: parsePressed,
	async handle(ctx, pressed) {
		// read while they're banned (Discord knows them either way)
		const n = await pressedNotice(ctx, pressed);
		try {
			await ctx.discord.unban(
				ctx.guild.id,
				pressed.user,
				auditBy(ctx, ctx.guildT.autoban.join.unbanned),
			);
		} catch (e) {
			log.warn("unban failed", { err: e });
			return fail(ctx.t.autoban.join.unbanFailed);
		}
		return update(
			noticeView(ctx.guildT, {
				...n,
				status: {
					t: "unbanned",
					by: ctx.user.id,
					at: Math.floor(ctx.now() / 1000),
				},
			}),
		);
	},
});

/**
 * Ban on a notice whose ban failed, or Ban again after Unban
 * (`AUTOBAN_BAN|<user>|<name>|<words>`): bans them, and the card says who did it.
 */
const banRoute: Route<Pressed, InServer> = route<Pressed, InServer>({
	prefix: "AUTOBAN_BAN",
	requires: banning,
	parse: parsePressed,
	async handle(ctx, pressed) {
		const n = await pressedNotice(ctx, pressed);
		try {
			await ctx.discord.ban(
				ctx.guild.id,
				pressed.user,
				auditBy(ctx, ctx.guildT.autoban.join.bannedAudit),
			);
		} catch (e) {
			log.warn("ban failed", { err: e });
			return fail(ctx.t.autoban.join.banFailed);
		}
		return update(
			noticeView(ctx.guildT, {
				...n,
				status: {
					t: "banned",
					by: ctx.user.id,
					at: Math.floor(ctx.now() / 1000),
				},
			}),
		);
	},
});

/** Who may change the words: as the panel. */
const changing: InServer = {
	guild: true,
	runner: ["manage_server", "ban_members"],
};

/** The word in a remove or undo button's custom_id. */
const parseWord = ([word]: string[]) =>
	word ? { word: unescape(word) } : undefined;

/** The answer after a word is removed or added back, with Undo or Remove. */
function wordAnswer(text: Text, label: PlainLike, customId: string) {
	return reply(
		layout([section(text, button({ label, emoji: "↩️", customId }))]),
		{ visibility: "private" },
	);
}

/** ⋯ Remove “word” from autoban, on a notice (`AUTOBAN_UNWORD|<word>`), with Undo. */
const removeWordRoute = route<{ word: string }, InServer>({
	prefix: "AUTOBAN_UNWORD",
	requires: changing,
	parse: parseWord,
	async handle(ctx, { word }) {
		const j = ctx.t.autoban.join;
		const listed = (await loadAutoban(ctx.guild.id)).words.includes(word);
		if (!listed)
			return reply(j.notListed(word), {
				visibility: "private",
				tone: "warning",
			});
		await removeAutobanWords(ctx.guild.id, new Set([word]));
		return wordAnswer(
			j.wordRemoved(word),
			ctx.t.autoban.panel.undo,
			addWordRoute.id(escape(word)),
		);
	},
});

/** Undo after Remove “word” (`AUTOBAN_READD|<word>`): the word is listed again. */
const addWordRoute = route<{ word: string }, InServer>({
	prefix: "AUTOBAN_READD",
	requires: changing,
	parse: parseWord,
	async handle(ctx, { word }) {
		await addAutobanWords(ctx.guild.id, [word]);
		return update(layout([textBlock(ctx.t.autoban.join.wordBack(word))]));
	},
});

export const noticeRoutes = [
	unbanRoute,
	banRoute,
	removeWordRoute,
	addWordRoute,
];
