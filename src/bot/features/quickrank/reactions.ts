// Reaction ranking: someone who may rank reacts with a rank emoji on a member's message,
// the bot adds ✅, and once they click it (within a minute) the member gets the roles of
// every rank emoji they added. On the bot's own message in a ticket (its header), the
// ticket's member gets them.

import {
	canManageRole,
	emoji,
	markup,
	mention,
	message,
	raw,
	roleDisplay,
	type ReactionCtx,
	type ReactionPayload,
	Text,
} from "../../framework";
import { ticketOwner } from "../tickets";
import {
	giveRoles,
	rankAnnouncement,
	rankerRights,
	rolesToGive,
	splitByHas,
} from "./grant";
import { loadQuickrankConfig, type QuickrankConfig } from "./storage";
import { shownName } from "../../../lib/shown-name";
import type { RoleId, UserId } from "../../../lib/snowflake";
import { MINUTE } from "../../../lib/time-units";

const CONFIRM = "✅";
const CONFIRM_WITHIN_MS = MINUTE;

/** The reaction hook: what it needs between reactions is its own, one per bot process. */
export function createRankReactions(): (
	reaction: ReactionPayload,
	ctx: ReactionCtx,
) => Promise<boolean> {
	/**
	 * guild|message|ranker of the rankings waiting for their ✅ (one each), with the emojis
	 * added while the ranking was starting; undefined once its collector sees them itself.
	 */
	const waiting = new Map<string, string[] | undefined>();
	return async function onRankReaction(reaction, ctx) {
		const emojiId = reaction.emoji.id;
		const ranker = reaction.member;
		if (!emojiId || !ranker) return false;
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
	}: {
		emojiId: string;
		ranker: NonNullable<ReactionPayload["member"]>;
		takeEarly: () => string[];
		done: () => void;
	},
): Promise<boolean> {
	const guildId = ctx.guild.id;
	const config = await loadQuickrankConfig(guildId);
	const rights = rankerRights(ctx.guilds, guildId, config, {
		id: reaction.user_id,
		roles: ranker.roles,
	});
	const first = config.byEmoji[emojiId];
	if (!rights || !first) return false;
	const { isManager } = rights;

	const target = await targetOf(reaction, ctx);
	if (!target) return false;

	const roleIds = [first];
	for (const id of takeEarly()) {
		const more = config.byEmoji[id];
		if (more) roleIds.push(more);
	}
	let confirmed = false;
	const collector = ctx.collect.reactions(reaction.message_id, {
		ends: { afterMs: CONFIRM_WITHIN_MS },
		on(r) {
			if (r.user_id !== reaction.user_id) return;
			if (!r.emoji.id) {
				if (r.emoji.name === CONFIRM) {
					confirmed = true;
					collector.end();
				}
				return;
			}
			const more = config.byEmoji[r.emoji.id];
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
			const answer = await giveConfirmed(ctx, {
				ranker: { id: reaction.user_id, member: ranker, isManager },
				target,
				roleIds,
				config,
			});
			await ctx.discord.send(ctx.channelId, message(answer));
		},
	});
	await ctx.discord.react(ctx.channelId, reaction.message_id, CONFIRM);
	return true;
}

/**
 * Who the reaction ranks: the message's author, or on the bot's own message, the member
 * whose ticket it is in (none outside tickets).
 */
async function targetOf(
	reaction: ReactionPayload,
	ctx: ReactionCtx,
): Promise<UserId | undefined> {
	const author =
		reaction.message_author_id ??
		(await ctx.discord.fetchMessage(ctx.channelId, reaction.message_id))
			?.authorId;
	if (author === undefined || author !== ctx.guilds.botUserId) return author;
	return await ticketOwner(ctx, ctx.channelId);
}

/** Gives the roles once the ranker confirmed; what to say in the channel. */
async function giveConfirmed(
	ctx: ReactionCtx,
	opts: {
		ranker: {
			id: UserId;
			member: NonNullable<ReactionPayload["member"]>;
			isManager: boolean;
		};
		target: UserId;
		roleIds: RoleId[];
		config: QuickrankConfig;
	},
): Promise<Text> {
	const guildId = ctx.guild.id;
	const { ranker } = opts;
	/** An answer to the ranker: why nothing was given. */
	const toRanker = (text: Text) =>
		markup`${mention({ user: ranker.id, ping: true })}, ${text}`;
	const member = await ctx.discord.member(guildId, opts.target);
	if (!member)
		return toRanker(
			raw(
				`Member <@${opts.target}> not found. Are they still on the server?`,
			),
		);
	const ranked = rolesToGive(
		ctx,
		guildId,
		opts.config,
		opts.roleIds,
		member.roles,
	);
	const asRanker = {
		...ctx,
		user: {
			id: ranker.id,
			roles: ranker.member.roles,
		},
	};
	for (const role of ranked) {
		if (role.deleted)
			return toRanker(raw(`${emoji("error")} Role not found.`));
		if (role.has) continue;
		const shown = roleDisplay(ctx.guilds, guildId, role.id);
		// one line in the channel, saying which refusal it is
		const theirs = ranker.isManager
			? true
			: canManageRole(asRanker, role.id, "runner");
		if (theirs !== true)
			return toRanker(
				raw(
					theirs === "permission"
						? `${emoji("error")} You need the **Manage Roles** permission to give ${shown}.`
						: `${emoji("error")} ${shown} is above your highest role, so you can't give it.`,
				),
			);
		const bot = canManageRole(asRanker, role.id, "bot");
		if (bot !== true)
			return toRanker(
				raw(
					bot === "permission"
						? `${emoji("error")} I need the **Manage Roles** permission to give ${shown}.`
						: `${emoji("error")} ${shown} is above my highest role: move my role above it to let me give it.`,
				),
			);
	}
	const roles = splitByHas(ranked);
	await giveRoles(ctx, guildId, member, roles.give, {
		id: ranker.id,
		// the name the server shows
		name: shownName({
			nick: ranker.member.nick,
			globalName: ranker.member.user.global_name,
			username: ranker.member.user.username,
		}),
	});
	const said = rankAnnouncement(ctx, {
		guildId,
		giverId: ranker.id,
		member,
		roles,
		explicit: opts.roleIds,
	});
	// posted in the channel, not a reply: "No roles were given" names who it answers
	return roles.give.length
		? said
		: new Text(`<@${ranker.id}>, ${said.markdown}`, said.pings);
}
