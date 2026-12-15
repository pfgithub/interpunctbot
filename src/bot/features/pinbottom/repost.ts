// Posting the pinbottom message again after someone else's message, and deleting the
// previous copy: at most once every 5 seconds per channel. The 5 seconds count from the last
// copy, whose id says when it was posted; a message in the meantime posts it once they are
// over (one timer per channel, in the bot process's Reposter). Setting the message posts it
// at once (postCopy, from the panel).

import type * as d from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { mentionsIn } from "../../../lib/allowed-mentions";
import { snowflakeTime } from "../../../lib/snowflake";
import {
	designLayout,
	storedDesign,
	textWithMentions,
	type BackgroundCtx,
} from "../../framework";
import { loadPinbottom, updatePinbottom } from "./storage";

const log = logger("pinbottom");

const THROTTLE_MS = 5000;

type RepostCtx = Pick<BackgroundCtx, "guild" | "guilds" | "discord" | "now">;

/**
 * Posts the channel's pinbottom message again, if it has one, deletes the previous copy and
 * remembers the new one; throws if it can't post. A copy that lands after the message was
 * stopped (Stop came while it was on its way) is deleted again.
 */
export async function postCopy(
	ctx: RepostCtx,
	channelId: string,
): Promise<void> {
	const p = await loadPinbottom(ctx.guild.id, channelId);
	if (!p?.message || !ctx.guilds.channel(channelId)) return;
	const text = p.message;
	// what the setter could ping (decided when it was set); older configs: the text was
	// mention-stripped at set time unless the setter had Mention Everyone, so whatever
	// mentions it still has
	const pings = p.mentions ?? mentionsIn(text);
	const design = storedDesign(p.design);
	const sent = await ctx.discord.send(
		channelId,
		design
			? designLayout(design, (t) => textWithMentions(t, pings))
			: { text: textWithMentions(text, pings) },
	);
	if (p.lastCopy) await deleteCopy(ctx, channelId, p.lastCopy);
	const stillOn = await updatePinbottom(ctx.guild.id, channelId, (q) => {
		if (!q.message) return false;
		q.lastCopy = sent.id;
		return true;
	});
	if (!stillOn) await deleteCopy(ctx, channelId, sent.id);
}

/** Deletes a copy; one deleted already, or without permission, is only logged. */
export async function deleteCopy(
	ctx: Pick<RepostCtx, "discord">,
	channelId: string,
	messageId: string,
): Promise<void> {
	await ctx.discord
		.deleteMessages(channelId, [messageId])
		.catch((e: unknown) => log.warn("deleting a copy failed", { err: e }));
}

/** The message hook's reposting, with the channels waiting for the 5 seconds to pass. */
export type Reposter = {
	/** someone (not a bot) sent a message in a server channel */
	afterMessage: (
		msg: d.GatewayMessageCreateDispatchData,
		ctx: BackgroundCtx | undefined,
	) => Promise<void>;
};

/** A reposter with its own timers: one per bot process (the pinbottom feature). */
export function createReposter(): Reposter {
	/**
	 * channel id → its copy is being posted (`again`: a message came meanwhile, so it is
	 * posted again once the 5 seconds are over), or the timer that posts it then
	 */
	const busy = new Map<string, { again: boolean } | NodeJS.Timeout>();

	/** Posts the channel's copy in `ms`, unless one is on its way already. */
	const later = (ctx: RepostCtx, channelId: string, ms: number) => {
		const timer = setTimeout(() => void post(ctx, channelId), ms);
		timer.unref?.();
		busy.set(channelId, timer);
	};

	const post = async (ctx: RepostCtx, channelId: string) => {
		const posting = { again: false };
		busy.set(channelId, posting);
		try {
			await postCopy(ctx, channelId);
		} catch (e) {
			// a channel it can't post in any more must not stop the command
			log.warn("reposting failed", { err: e });
		}
		if (posting.again) later(ctx, channelId, THROTTLE_MS);
		else busy.delete(channelId);
	};

	return {
		async afterMessage(msg, ctx) {
			if (!ctx) return;
			const channelId = msg.channel_id;
			const now = busy.get(channelId);
			if (now) {
				if ("again" in now) now.again = true;
				return;
			}
			// held while the setting is read, so two messages at once post one copy
			const reading = { again: false };
			busy.set(channelId, reading);
			let wait = 0;
			try {
				const p = await loadPinbottom(ctx.guild.id, channelId);
				if (!p?.message) return void busy.delete(channelId);
				if (p.lastCopy)
					wait = snowflakeTime(p.lastCopy) + THROTTLE_MS - ctx.now();
			} catch (e) {
				busy.delete(channelId);
				throw e;
			}
			if (wait <= 0) return await post(ctx, channelId);
			later(ctx, channelId, wait);
		},
	};
}
