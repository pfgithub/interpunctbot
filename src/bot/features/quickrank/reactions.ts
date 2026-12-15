// Reaction ranking: someone who may rank reacts with a rank emoji on a member's message,
// the bot adds ✅, and once they click it (within a minute) the member gets the roles of
// every rank emoji they added. On the bot's own message in a ticket (its header), the
// ticket's member gets them.

import type * as d from "discord-api-types/v10";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	canManageRole,
	md,
	mention,
	message,
	raw,
	roleDisplay,
	type ReactionCtx,
	type Text,
} from "../../framework";
import { ticketOwner } from "../tickets";
import {
	giveRoles,
	isQuickrankManager,
	rankedMessage,
	rankedRoles,
	split,
} from "./grant";
import { loadQuickrankConfig, type QuickrankConfig } from "./storage";

const CONFIRM = "✅";
const CONFIRM_WITHIN_MS = 60 * 1000;

/** guild|message|ranker of the rankings waiting for their ✅ (one each). */
const waiting = new Set<string>();

export async function onRankReaction(
	reaction: d.GatewayMessageReactionAddDispatchData,
	ctx: ReactionCtx,
): Promise<boolean> {
	const emojiId = reaction.emoji.id;
	const ranker = reaction.member;
	if (!emojiId || !ranker) return false;
	const guildId = ctx.guild.id;
	const key = `${guildId}|${reaction.message_id}|${reaction.user_id}`;
	if (waiting.has(key)) return false;
	// taken before the first await: a second rank emoji added at once must not start a
	// second ranking (both would give roles and announce them)
	waiting.add(key);
	let collecting = false;
	try {
		collecting = await startRanking(reaction, ctx, {
			emojiId,
			ranker,
			key,
		});
		return collecting;
	} finally {
		if (!collecting) waiting.delete(key);
	}
}

/** Waits for the ranker's ✅ if they may rank with this emoji; whether it does. */
async function startRanking(
	reaction: d.GatewayMessageReactionAddDispatchData,
	ctx: ReactionCtx,
	{
		emojiId,
		ranker,
		key,
	}: { emojiId: string; ranker: d.APIGuildMember; key: string },
): Promise<boolean> {
	const guildId = ctx.guild.id;
	const config = await loadQuickrankConfig(guildId);
	const isManager = isQuickrankManager(config, ranker.roles);
	const perms = ctx.guilds.guildPermissions(
		guildId,
		reaction.user_id,
		ranker.roles,
	);
	const canRank =
		isManager ||
		(perms !== undefined && (perms & P.ManageRoles) === P.ManageRoles);
	const first = config.emojiAlias[emojiId];
	if (!canRank || !first) return false;

	const target = await targetOf(reaction, ctx);
	if (!target) return false;

	const roleIds = [first.role];
	let confirmed = false;
	const collector = ctx.collect.reactions(reaction.message_id, {
		time: CONFIRM_WITHIN_MS,
		on(r) {
			if (r.user_id !== reaction.user_id) return;
			if (!r.emoji.id) {
				if (r.emoji.name === CONFIRM) {
					confirmed = true;
					collector.end();
				}
				return;
			}
			const more = config.emojiAlias[r.emoji.id];
			if (more) roleIds.push(more.role);
		},
		async end() {
			waiting.delete(key);
			if (!confirmed) {
				await ctx.discord.unreact(
					ctx.channelId,
					reaction.message_id,
					CONFIRM,
				);
				return;
			}
			const answer = await rank(ctx, {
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
	reaction: d.GatewayMessageReactionAddDispatchData,
	ctx: ReactionCtx,
): Promise<string | undefined> {
	const author =
		reaction.message_author_id ??
		(await ctx.discord.fetchMessage(ctx.channelId, reaction.message_id))
			?.authorId;
	if (author === undefined || author !== ctx.guilds.botUserId) return author;
	return await ticketOwner(ctx, ctx.channelId);
}

/** Gives the roles once the ranker confirmed; what to say in the channel. */
async function rank(
	ctx: ReactionCtx,
	opts: {
		ranker: {
			id: string;
			member: d.APIGuildMember;
			isManager: boolean;
		};
		target: string;
		roleIds: string[];
		config: QuickrankConfig;
	},
): Promise<Text> {
	const guildId = ctx.guild.id;
	const { ranker } = opts;
	const fail = (text: Text) =>
		md`${mention({ user: ranker.id, ping: true })}, ${text}`;
	const member = await ctx.discord.member(guildId, opts.target);
	if (!member)
		return fail(
			raw(
				`Member <@${opts.target}> not found. Are they still on the server?`,
			),
		);
	const ranked = rankedRoles(
		ctx,
		guildId,
		opts.config,
		opts.roleIds,
		member.roles,
	);
	const asRanker = {
		...ctx,
		user: { id: ranker.id, roles: ranker.member.roles },
	};
	for (const role of ranked) {
		if (role.deleted) return fail(raw(":x: Role not found."));
		if (role.has) continue;
		const shown = roleDisplay(ctx.guilds, guildId, role.id);
		if (
			!ranker.isManager &&
			canManageRole(asRanker, role.id, "runner") !== true
		)
			return fail(
				raw(`:x: You do not have permission to manage ${shown}.`),
			);
		if (canManageRole(asRanker, role.id, "bot") !== true)
			return fail(
				raw(`:x: I do not have permission to manage ${shown}.`),
			);
	}
	const roles = split(ranked);
	await giveRoles(ctx, guildId, member, roles.give, {
		id: ranker.id,
		// the name the server shows
		name:
			ranker.member.nick ??
			ranker.member.user.global_name ??
			ranker.member.user.username,
	});
	return rankedMessage(ctx, {
		guildId,
		giverId: ranker.id,
		member,
		roles,
		explicit: opts.roleIds,
	});
}
