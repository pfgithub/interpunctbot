// Reaction ranking: someone who may rank reacts with a rank emoji (a server emoji or a
// unicode one) on a member's message, the bot adds ✅, and once they click it (within a
// minute) the member gets the roles of every rank emoji they added. On the bot's own
// message in a ticket (its header), the ticket's member gets them. Taking their ✅ off
// within 15 minutes takes the roles back, as Undo does for the other ways of giving a
// rank; this process remembers the rankings for that long (a restart forgets them).

import {
	emojiText,
	roleText,
	canManageRole,
	mention,
	message,
	type ReactionCtx,
	type ReactionPayload,
	type ReactionRemovePayload,
	Text,
} from "../../framework";
import { ticketOwner } from "../tickets";
import {
	giveRoles,
	gotRanks,
	notGivenText,
	hadAlready,
	hasRanks,
	highestIds,
	rankerRights,
	rolesToGive,
	splitByHas,
} from "./grant";
import { announce, takeRolesBack } from "./give";
import type { Given, Target } from "./give-view";
import { CONFIRM_EMOJI } from "./panel";
import { loadQuickrankConfig, type QuickrankConfig } from "./storage";
import { shownName } from "../../../lib/shown-name";
import { ownGet } from "../../../lib/safekeys";
import type { GuildId, RoleId, UserId } from "../../../lib/snowflake";
import { MINUTE } from "../../../lib/time-units";

const CONFIRM = CONFIRM_EMOJI;
const CONFIRM_WITHIN_MS = MINUTE;
/** How long taking the ✅ off takes the roles back. */
const UNDO_WITHIN_MS = 15 * MINUTE;

/** A reaction's emoji as ranks store it: a custom emoji's id, or a unicode emoji. */
const emojiKey = (e: { id: string | null; name: string | null }) =>
	e.id ?? e.name ?? undefined;

/** A ranking given by reaction, until its ✅ comes off or UNDO_WITHIN_MS has passed. */
type GivenByReaction = { target: Target; given: Given; ranker: UserId };

/** The rankings given by reaction that taking the ✅ off can still undo, in this process. */
class Undoable {
	private readonly given = new Map<string, GivenByReaction>();

	private static key(guild: GuildId, messageId: string, ranker: string) {
		return `${guild}|${messageId}|${ranker}`;
	}

	/** Remembers a ranking for UNDO_WITHIN_MS (a later one on the message replaces it). */
	add(guild: GuildId, messageId: string, g: GivenByReaction): void {
		const key = Undoable.key(guild, messageId, g.ranker);
		this.given.set(key, g);
		setTimeout(() => {
			if (this.given.get(key) === g) this.given.delete(key);
		}, UNDO_WITHIN_MS).unref();
	}

	/** The ranking the ranker's ✅ on the message gave, forgotten as it's taken. */
	take(
		guild: GuildId,
		messageId: string,
		ranker: string,
	): GivenByReaction | undefined {
		const key = Undoable.key(guild, messageId, ranker);
		const g = this.given.get(key);
		this.given.delete(key);
		return g;
	}
}

/**
 * The reaction hooks: what they need between reactions is their own, one set per bot
 * process. `add` starts a ranking; `remove` undoes one when its ✅ comes off.
 */
export function createRankReactions(): {
	add: (reaction: ReactionPayload, ctx: ReactionCtx) => Promise<boolean>;
	remove: (
		reaction: ReactionRemovePayload,
		ctx: ReactionCtx,
	) => Promise<void>;
} {
	const undoable = new Undoable();
	return {
		add: rankReactionHook(undoable),
		async remove(reaction, ctx) {
			if (reaction.emoji.id || reaction.emoji.name !== CONFIRM) return;
			const g = undoable.take(
				ctx.guild.id,
				reaction.message_id,
				reaction.user_id,
			);
			if (!g) return;
			const refused = await undoConfirmed(ctx, g);
			if (refused)
				await ctx.discord.send(ctx.channelId, message(refused));
		},
	};
}

function rankReactionHook(
	undoable: Undoable,
): (reaction: ReactionPayload, ctx: ReactionCtx) => Promise<boolean> {
	/**
	 * guild|message|ranker of the rankings waiting for their ✅ (one each), with the emojis
	 * added while the ranking was starting; undefined once its collector sees them itself.
	 */
	const waiting = new Map<string, string[] | undefined>();
	return async function onRankReaction(reaction, ctx) {
		const emojiId = emojiKey(reaction.emoji);
		const ranker = reaction.member;
		// ✅ confirms a ranking; it starts none
		if (!emojiId || emojiId === CONFIRM || !ranker) return false;
		const guildId = ctx.guild.id;
		const key = `${guildId}|${reaction.message_id}|${reaction.user_id}`;
		if (waiting.has(key)) {
			const early = waiting.get(key);
			if (!early) return false;
			early.push(emojiId);
			return true;
		}
		// taken before the first await: a second rank emoji added at once must not start a
		// second ranking (both would give roles and announce them), and joins this one
		waiting.set(key, []);
		let collecting = false;
		try {
			collecting = await startRanking(reaction, ctx, {
				emojiId,
				ranker,
				takeEarly() {
					const early = waiting.get(key) ?? [];
					waiting.set(key, undefined);
					return early;
				},
				done: () => waiting.delete(key),
				undoable,
			});
			return collecting;
		} finally {
			if (!collecting) waiting.delete(key);
		}
	};
}

/**
 * Waits for the ranker's ✅ if they may rank with this emoji; whether it does. `takeEarly`:
 * the emojis they added while it was starting, `done`: when it stops waiting.
 */
async function startRanking(
	reaction: ReactionPayload,
	ctx: ReactionCtx,
	{
		emojiId,
		ranker,
		takeEarly,
		done,
		undoable,
	}: {
		emojiId: string;
		ranker: NonNullable<ReactionPayload["member"]>;
		takeEarly: () => string[];
		done: () => void;
		undoable: Undoable;
	},
): Promise<boolean> {
	const guildId = ctx.guild.id;
	const config = await loadQuickrankConfig(guildId);
	const rights = rankerRights(ctx.guilds, guildId, config, {
		id: reaction.user_id,
		roles: ranker.roles,
	});
	const first = ownGet(config.byEmoji, emojiId);
	if (!rights || !first) return false;
	const { isManager } = rights;

	const target = await targetOf(reaction, ctx);
	if (!target) return false;

	const roleIds = [first];
	for (const id of takeEarly()) {
		const more = ownGet(config.byEmoji, id);
		if (more) roleIds.push(more);
	}
	let confirmed = false;
	const collector = ctx.collect.reactions(reaction.message_id, {
		ends: { afterMs: CONFIRM_WITHIN_MS },
		on(r) {
			if (r.user_id !== reaction.user_id) return;
			const key = emojiKey(r.emoji);
			if (key === undefined) return;
			if (key === CONFIRM) {
				confirmed = true;
				collector.end();
				return;
			}
			const more = ownGet(config.byEmoji, key);
			if (more) roleIds.push(more);
		},
		async end() {
			done();
			if (!confirmed) {
				await ctx.discord.unreact(
					ctx.channelId,
					reaction.message_id,
					CONFIRM,
				);
				return;
			}
			const refused = await giveConfirmed(ctx, {
				ranker: { id: reaction.user_id, member: ranker, isManager },
				target,
				roleIds,
				config,
				remember: (given) =>
					undoable.add(guildId, reaction.message_id, {
						target,
						given,
						ranker: reaction.user_id,
					}),
			});
			if (refused)
				await ctx.discord.send(ctx.channelId, message(refused));
		},
	});
	await ctx.discord.react(ctx.channelId, reaction.message_id, CONFIRM);
	return true;
}

/**
 * Who the reaction ranks: the message's author, for that message; or on the bot's own
 * message, the member whose ticket it is in (none outside tickets).
 */
async function targetOf(
	reaction: ReactionPayload,
	ctx: ReactionCtx,
): Promise<Target | undefined> {
	const author =
		reaction.message_author_id ??
		(await ctx.discord.fetchMessage(ctx.channelId, reaction.message_id))
			?.authorId;
	if (author === undefined) return undefined;
	if (author !== ctx.guilds.botUserId)
		return {
			channel: ctx.channelId,
			message: reaction.message_id,
			member: author,
		};
	const owner = await ticketOwner(ctx, ctx.channelId);
	return owner && { channel: ctx.channelId, member: owner };
}

/**
 * Gives the roles once the ranker confirmed, and tells the channel as the other ways do (a
 * reply to the member's message); what to tell the ranker in the channel when it can't,
 * or which roles Discord didn't give.
 * `remember` gets what was given as soon as it is (its announcement is added once posted),
 * so the ✅ coming off can take it back.
 */
async function giveConfirmed(
	ctx: ReactionCtx,
	opts: {
		ranker: {
			id: UserId;
			member: NonNullable<ReactionPayload["member"]>;
			isManager: boolean;
		};
		target: Target;
		roleIds: RoleId[];
		config: QuickrankConfig;
		remember: (given: Given) => void;
	},
): Promise<Text | undefined> {
	const guildId = ctx.guild.id;
	const { ranker } = opts;
	// said in the channel, so in the server's words
	const t = ctx.guildT;
	const said = t.quickrank.reactions;
	/** An answer to the ranker: why nothing was given. */
	const toRanker = (text: Text) =>
		said.toRanker(mention({ user: ranker.id, ping: true }), text);
	const errorIcon = emojiText("error");
	const target = opts.target;
	const member = await ctx.discord.member(guildId, target.member);
	if (!member)
		return toRanker(
			said.notOnServer(mention({ user: target.member, ping: false })),
		);
	const ranked = rolesToGive(
		ctx,
		guildId,
		opts.config,
		opts.roleIds,
		member.roles,
	);
	for (const role of ranked) {
		if (role.deleted) return toRanker(said.roleDeleted(errorIcon));
		if (role.has) continue;
		const refused = refusal(ctx, ranker, role.id);
		if (refused) return toRanker(refused);
	}
	const roles = splitByHas(ranked);
	if (!roles.give.length)
		return toRanker(
			hasRanks(t, target.member, hadAlready(roles.has, opts.roleIds)),
		);
	const done = await giveRoles(ctx, guildId, member, roles.give, {
		id: ranker.id,
		// the name the server shows
		name: shownName({
			nick: ranker.member.nick,
			globalName: ranker.member.user.global_name,
			username: ranker.member.user.username,
		}),
	});
	const notGiven = notGivenText(t, done.failed);
	if (!done.given.length && notGiven)
		return toRanker(said.notGiven(errorIcon, notGiven));
	const given: Given = { roles: highestIds(done.given) };
	opts.remember(given);
	const announcement = await announce(
		ctx,
		target,
		gotRanks(t, {
			member: target.member,
			roles: given.roles,
			giver: ranker.id,
			forMessage: target.message !== undefined,
		}),
	);
	if (announcement) given.announcement = announcement;
	return notGiven && toRanker(said.notGiven(errorIcon, notGiven));
}

/**
 * Why the ranker can't give (or take back) `role`, as one line in the channel: they need
 * Manage Roles and a role above it unless they have a quickrank role, and inter·punct needs
 * the same; undefined if they can.
 */
function refusal(
	ctx: ReactionCtx,
	ranker: { id: UserId; member: { roles: RoleId[] }; isManager: boolean },
	role: RoleId,
): Text | undefined {
	const said = ctx.guildT.quickrank.reactions;
	const errorIcon = emojiText("error");
	const asRanker = {
		...ctx,
		user: { id: ranker.id, roles: ranker.member.roles },
	};
	const shown = roleText(ctx.guilds, ctx.guild.id, role);
	const theirs = ranker.isManager
		? true
		: canManageRole(asRanker, role, "runner");
	if (theirs !== true)
		return theirs === "permission"
			? said.youNeedManageRoles(errorIcon, shown)
			: said.aboveYours(errorIcon, shown);
	const bot = canManageRole(asRanker, role, "bot");
	if (bot !== true)
		return bot === "permission"
			? said.iNeedManageRoles(errorIcon, shown)
			: said.aboveMine(errorIcon, shown);
	return undefined;
}

/**
 * The ranker took their ✅ off: the roles it gave are taken back, if they may still give
 * them (else what to tell them in the channel), and the announcement says so.
 */
async function undoConfirmed(
	ctx: ReactionCtx,
	g: GivenByReaction,
): Promise<Text | undefined> {
	const guildId = ctx.guild.id;
	const said = ctx.guildT.quickrank.reactions;
	const toRanker = (text: Text) =>
		said.toRanker(mention({ user: g.ranker, ping: true }), text);
	const member = await ctx.discord.member(guildId, g.ranker);
	if (!member) return undefined;
	const config = await loadQuickrankConfig(guildId);
	const rights = rankerRights(ctx.guilds, guildId, config, {
		id: g.ranker,
		roles: member.roles,
	});
	if (!rights) return toRanker(said.cantTakeBack(emojiText("error")));
	const ranker = { id: g.ranker, member, isManager: rights.isManager };
	for (const role of g.given.roles) {
		if (!ctx.guilds.role(guildId, role)) continue;
		const refused = refusal(ctx, ranker, role);
		if (refused) return toRanker(refused);
	}
	await takeRolesBack(ctx, guildId, g.target, g.given, {
		id: g.ranker,
		name: shownName({
			nick: member.nick,
			globalName: member.user.globalName,
			username: member.user.username,
		}),
	});
	return undefined;
}
