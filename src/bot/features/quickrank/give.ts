// Give a rank from the member's message. A moderator right-clicks (or long-presses) the
// message a member posted, like a speedrun submission, and picks Apps → interpunct. The
// menu that opens has a button per rank they may give, each with its emoji: one tap gives
// it (the ranks it also gives come with it). When the server has more ranks than fit, or
// timed ranks, the menu also has Give a rank: a private panel with every rank and "Type
// their time", a box for the member's time. The announcement is a reply to that message,
// so the channel sees which run got which rank; the panel then shows an Undo, which takes
// the roles back and says so on the announcement.
//
// Taps on a phone: hold the message, Apps, interpunct, the rank (4). Reacting with a
// rank's emoji (reactions.ts) is the quickest way: hold, the emoji, ✅ (3).

import { optional } from "../../../lib/optional";
import { RESTJSONErrorCodes } from "discord-api-types/v10";
import { discordErrorCode } from "../../../lib/discord-errors";
import { firstLine } from "../../../lib/text";
import { logger } from "../../../observability/log";
import {
	code,
	callOf,
	type Catalog,
	docsError,
	type Ctx,
	typedTime,
	element,
	fail,
	type FetchedMessage,
	type GuildCtx,
	inServer,
	type InServer,
	MAX_CHOICES,
	messageAction,
	refusedForPermission,
	reply,
	type Response,
	type Text,
	type Plain,
	mention,
	userMarkdown,
	warning,
} from "../../framework";
import { customEmojiMarkup } from "../../../lib/emoji-markup";
import {
	cantGive,
	giveRoles,
	giverOf,
	gotRanks,
	hadAlready,
	hasRanks,
	highestIds,
	loadRanker,
	mayGive,
	type Ranker,
	rolesToGive,
	splitByHas,
} from "./grant";
import { quickrankCommand } from "./panel";
import {
	stageOf,
	GIVE_TAG,
	renderGive,
	timeForm,
	type Given,
	type Msg,
	type State,
	type Target,
} from "./give-view";
import { cut, ranksOf, roleList, type Rank } from "./ranks";
import type {
	GuildId,
	MessageId,
	RoleId,
	UserId,
} from "../../../lib/snowflake";
import { plainOf } from "../../framework";

const log = logger("quickrank");

/** Whether the ctx's user may give ranks at all (Manage Roles or a quickrank role). */
const ranking = (ctx: Ctx): Promise<Ranker | undefined> =>
	ctx.guild ? loadRanker(ctx, ctx.guild.id) : Promise.resolve(undefined);

/** The ranks the ctx's user may give, highest first. */
function ranksFor(ctx: Ctx, r: Ranker): Rank[] {
	return ranksOf(ctx.guilds, r.guildId, r.config).filter(
		(rank) =>
			!!ctx.guilds.role(r.guildId, rank.role) &&
			mayGive(ctx, r, rank.role),
	);
}

const roleName = (ctx: Ctx, guildId: GuildId, id: RoleId): Plain | string =>
	ctx.guilds.role(guildId, id)?.name ?? ctx.t.quickrank.give.deletedRole;

/** The first line of the message, short enough for the form, quoted (markdown). */
function quotedLine(t: Catalog, m: FetchedMessage): Text {
	const short = firstLine(m.content);
	// the member's own markdown, as it is
	return short
		? t.quickrank.give.quoted(userMarkdown(short))
		: t.quickrank.give.noText;
}

async function authorMember(ctx: GuildCtx, m: FetchedMessage) {
	if (m.authorId === ctx.guilds.botUserId) return undefined;
	return await ctx.discord.member(ctx.guild.id, m.authorId);
}

/** The panel's state for a member's message, before anything is given. */
async function initialState(
	ctx: GuildCtx,
	r: Ranker,
	ranks: Rank[],
	m: FetchedMessage,
	memberRoles: readonly RoleId[],
): Promise<State> {
	const name = (id: RoleId) => roleName(ctx, r.guildId, id);
	// a button shows a custom emoji by its id; the name is for everywhere else
	const emojiOf = (id: string) => {
		const e = ctx.guilds.emoji(r.guildId, id);
		return e ? customEmojiMarkup(e) : id;
	};
	const emojis = ranks.map((x) => (x.emoji ? emojiOf(x.emoji) : undefined));
	return {
		channel: m.channelId,
		message: m.id,
		member: m.authorId,
		snippet: quotedLine(ctx.t, m).node,
		ranks: ranks.map((x, i) => ({
			role: x.role,
			label: plainOf(name(x.role)).slice(0, 80),
			...(emojis[i] ? { emoji: emojis[i] } : {}),
			has: memberRoles.includes(x.role),
		})),
		also: ranks
			.filter((x) => x.gives.length)
			.slice(0, 5)
			// stored in the panel's state as its tree
			.map(
				(x) =>
					ctx.t.quickrank.give.alsoGives(
						plainOf(name(x.role)),
						ctx.t.framework.format.list(x.gives.map(name), "and"),
					).node,
			),
		timed: ranks.some((x) => x.time !== undefined),
	};
}

/** Whether the ranks fit in the interpunct menu itself, one button each. */
const inMenu = (ranks: Rank[]) => ranks.length <= MAX_CHOICES;

export const giveAction = messageAction({
	id: "rank",
	label: (t) => t.quickrank.give.action,
	// its own button only when the menu can't give every rank: too many, or a time to type
	async offer(ctx, m) {
		if (!inServer(ctx) || m.authorId === ctx.guilds.botUserId) return false;
		const r = await ranking(ctx);
		const ranks = r ? ranksFor(ctx, r) : [];
		return (
			ranks.length > 0 &&
			(!inMenu(ranks) || ranks.some((x) => x.time !== undefined))
		);
	},
	// otherwise each rank is a button in the menu: one press gives it
	async choices(ctx, m) {
		if (!inServer(ctx) || m.authorId === ctx.guilds.botUserId) return [];
		const r = await ranking(ctx);
		const ranks = r ? ranksFor(ctx, r) : [];
		if (!r || !ranks.length || !inMenu(ranks)) return [];
		const member = await authorMember(ctx, m);
		if (!member) return [];
		return (await initialState(ctx, r, ranks, m, member.roles)).ranks.map(
			(x) => ({
				label: cut(ctx.t.quickrank.give.giveRank(x.label), 80),
				value: x.role,
				...(x.emoji ? { emoji: x.emoji } : {}),
				...(x.has ? { disabled: true } : {}),
			}),
		);
	},
	async run(ctx, m, choice) {
		// offered only in servers (offer and choices above), its buttons on the menu's answer there
		if (!inServer(ctx)) throw new Error("rank given outside a server");
		const r = await ranking(ctx);
		if (!r) return fail(ctx.t.quickrank.give.cantRank);
		const ranks = ranksFor(ctx, r);
		if (!ranks.length)
			return fail(
				ctx.t.quickrank.give.noRanks(
					await callOf(ctx, quickrankCommand),
				),
			);
		const member = await authorMember(ctx, m);
		if (!member) return fail(ctx.t.quickrank.give.memberLeft);
		const state = await initialState(ctx, r, ranks, m, member.roles);
		if (choice === undefined)
			return await givePanel.create(ctx, state, {
				visibility: "private",
			});
		// a rank's button in the menu: give it, then the same panel with its Undo
		// the choice is a rank's role (choices above)
		const result = await give(ctx, state, new Set([choice as RoleId]));
		if ("response" in result) return result.response;
		return await givePanel.create(
			ctx,
			{ ...state, given: result.given },
			{ visibility: "private" },
		);
	},
});

// ---------------------------------------------------------------- giving

/**
 * Gives the picked ranks (and what they give) to `s.member`, and tells the channel; the
 * roles given, or why not. Every way of giving a rank by a command or a button comes here
 * (the menu, Give a rank, /rank, a ticket's rank menu), so they answer alike.
 */
export async function give(
	ctx: Ctx,
	s: Target,
	picked: ReadonlySet<RoleId>,
): Promise<{ given: Given } | { response: Response }> {
	const r = await ranking(ctx);
	if (!r)
		return {
			response: fail(ctx.t.quickrank.give.cantRank),
		};
	// a rank removed meanwhile; whether they may give it is cantGive's, which says why not
	const ranks = new Set(
		ranksOf(ctx.guilds, r.guildId, r.config).map((x) => x.role),
	);
	if (![...picked].every((id) => ranks.has(id)))
		return { response: fail(ctx.t.quickrank.give.gone) };
	const member = await ctx.discord.member(r.guildId, s.member);
	if (!member)
		return {
			response: await docsError(ctx, "/errors/quickrank/invalid-member"),
		};
	const ranked = rolesToGive(
		ctx,
		r.guildId,
		r.config,
		[...picked],
		member.roles,
	);
	for (const role of ranked) {
		if (role.deleted)
			return {
				response: await docsError(
					ctx,
					"/errors/quickrank/deleted-role",
				),
			};
		if (role.has) continue;
		const refused = await cantGive(ctx, role.id, r.isManager);
		if (refused) return { response: refused };
	}
	const roles = splitByHas(ranked);
	if (!roles.give.length)
		return {
			response: reply(
				hasRanks(ctx.t, s.member, hadAlready(roles.has, picked)),
				{ visibility: "private" },
			),
		};
	await giveRoles(ctx, r.guildId, member, roles.give, giverOf(ctx));
	const given = highestIds(roles.give);
	const announcement = await announce(
		ctx,
		s,
		gotRanks(ctx.guildT, {
			member: s.member,
			roles: given,
			giver: ctx.user.id,
			forMessage: s.message !== undefined,
		}),
	);
	return {
		given: { roles: given, ...optional("announcement", announcement) },
	};
}

/**
 * Posts the announcement under the member's message, or on its own if there is none (or it
 * was deleted meanwhile). When Discord refuses the post the roles stay given: the panel says
 * it couldn't post, and Undo still takes them back.
 */
export async function announce(
	ctx: Pick<Ctx, "discord"> & { guild?: { id: GuildId } },
	s: Target,
	text: Text,
): Promise<MessageId | undefined> {
	const refused = (e: unknown) => {
		if (!refusedForPermission(e)) throw e;
		log.warn("discord refused the announcement", {
			guild: ctx.guild?.id,
			channel: s.channel,
		});
		return undefined;
	};
	if (s.message === undefined)
		return ctx.discord.send(s.channel, { text }).then((m) => m.id, refused);
	try {
		return (
			await ctx.discord.send(s.channel, {
				text,
				replyTo: s.message,
				replyPing: false,
			})
		).id;
	} catch (e) {
		const error = discordErrorCode(e);
		// a reply to a deleted message is an invalid form body
		if (
			error !== RESTJSONErrorCodes.InvalidFormBodyOrContentType &&
			error !== RESTJSONErrorCodes.UnknownMessage
		)
			return refused(e);
	}
	return ctx.discord.send(s.channel, { text }).then((m) => m.id, refused);
}

/** The timed rank a typed time is under (the ranks under it come with it). */
async function timedRank(
	ctx: Ctx,
	typed: string,
): Promise<{ role: RoleId } | { response: Response }> {
	const r = await ranking(ctx);
	const ms = typedTime(typed);
	if (ms === undefined)
		return {
			response: warning(ctx.t.quickrank.give.cantReadTime(code(typed))),
		};
	const fits = (r ? ranksFor(ctx, r) : [])
		.flatMap(({ role, time }) =>
			time !== undefined && ms < time ? [{ role, time }] : [],
		)
		.sort((a, b) => a.time - b.time)[0];
	return fits
		? { role: fits.role }
		: {
				response: warning(
					ctx.t.quickrank.give.noTimedRank(code(typed)),
				),
			};
}

async function takeBack(
	ctx: Ctx,
	s: State,
	given: Given,
): Promise<Response | undefined> {
	const r = await ranking(ctx);
	if (!r) return fail(ctx.t.quickrank.give.cantTakeBack);
	for (const id of given.roles) {
		if (!ctx.guilds.role(r.guildId, id)) continue;
		const refused = await cantGive(ctx, id, r.isManager);
		if (refused) return refused;
	}
	await takeRolesBack(ctx, r.guildId, s, given, giverOf(ctx));
	return undefined;
}

/**
 * Takes the given roles back from the member (those the server still has) and crosses out
 * the announcement, if there is one, naming `taker` there and in the audit log. Undo and
 * taking the ✅ off a reaction ranking (reactions.ts) come here, once they're allowed to.
 */
export async function takeRolesBack(
	ctx: Pick<Ctx, "discord" | "guildT" | "guilds">,
	guildId: GuildId,
	s: Target,
	given: Given,
	taker: { id: UserId; name: string },
): Promise<void> {
	const roles = given.roles;
	for (const id of roles)
		if (ctx.guilds.role(guildId, id))
			await ctx.discord.removeRole(
				guildId,
				s.member,
				id,
				ctx.guildT.framework.format.auditReason(
					ctx.guildT.quickrank.grant.takenBack,
					taker,
				),
			);
	const announcement = given.announcement;
	if (!announcement) return;
	try {
		await ctx.discord.editText(
			s.channel,
			announcement,
			ctx.guildT.quickrank.grant.gotTakenBack(
				mention({ user: s.member, ping: false }),
				roleList(ctx.guildT, roles),
				mention({ user: taker.id, ping: false }),
				s.message !== undefined,
			),
		);
	} catch (e) {
		// the announcement was deleted, or the bot can't edit it there any more: the roles
		// are taken back all the same
		const error = discordErrorCode(e);
		if (
			error === RESTJSONErrorCodes.UnknownMessage ||
			error === RESTJSONErrorCodes.UnknownChannel
		)
			log.debug("announcement gone", { channel: s.channel });
		else if (refusedForPermission(e))
			log.warn("discord refused the announcement edit", {
				guild: guildId,
				channel: s.channel,
				err: e,
			});
		else throw e;
	}
}

export const givePanel = element<State, Msg, InServer>({
	kind: "QUICKRANK_GIVE",
	requires: { guild: true },
	encode: (msg) =>
		msg.t === "give"
			? [GIVE_TAG.give, msg.role]
			: msg.t === "pick"
				? [GIVE_TAG.pick, String(msg.part)]
				: [GIVE_TAG[msg.t]],
	decode([tag, a, ...rest]) {
		switch (tag) {
			case GIVE_TAG.give:
				// the ids are the ones the bot put in its own custom_id
				return a && /^\d+$/.test(a)
					? { t: "give", role: a as RoleId }
					: undefined;
			// a select's choice comes after its parts
			case GIVE_TAG.pick: {
				// a select's part (one digit) comes before its values; an id without one
				// is read as part 0
				const parted = a !== undefined && /^\d$/.test(a);
				const values = parted ? rest : a ? [a, ...rest] : [];
				return {
					t: "pick",
					part: parted ? Number(a) : 0,
					values: values as RoleId[],
				};
			}
			case GIVE_TAG.time:
				return { t: "time" };
			case GIVE_TAG.undo:
				return { t: "undo" };
			default:
				return undefined;
		}
	},
	render: renderGive,
	async update(s, msg, ctx) {
		const stage = stageOf(s);
		if (msg.t === "undo") {
			if (stage.t !== "given") return {};
			const refused = await takeBack(ctx, s, stage.given);
			return refused
				? { response: refused }
				: { state: { ...s, undone: true } };
		}
		if (stage.t !== "picking") return {};
		let role: RoleId | undefined;
		if (msg.t === "time") {
			// the button opens the form; the form's answer comes back here
			if (!ctx.input?.fields.has("time"))
				return { modal: timeForm(ctx.t) };
			const fit = await timedRank(ctx, ctx.input.text("time"));
			if ("response" in fit) return { response: fit.response };
			role = fit.role;
		} else role = msg.t === "give" ? msg.role : msg.values[0];
		if (!role) return {};
		const result = await give(ctx, s, new Set([role]));
		if ("response" in result) return { response: result.response };
		return { state: { ...s, given: result.given } };
	},
});

/**
 * Gives the picked ranks for a command or a ticket's menu, where there's no message of the
 * member's: the announcement goes in the channel and the giver gets Undo privately, as from
 * the menu on a message.
 */
export async function giveFromCommand(
	ctx: GuildCtx,
	member: UserId,
	picked: ReadonlySet<RoleId>,
): Promise<Response> {
	const target: Target = { channel: ctx.channelId, member };
	const result = await give(ctx, target, picked);
	if ("response" in result) return result.response;
	return await givePanel.create(
		ctx,
		{
			...target,
			snippet: "",
			ranks: [],
			also: [],
			timed: false,
			given: result.given,
		},
		{ visibility: "private" },
	);
}
