// Posting the pinbottom message again after someone else's message (or when it's set), and deleting the
// previous copy: at most once every 5 seconds per channel; a message in the meantime
// posts it once the 5 seconds are over.

import type * as d from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { mentionsIn } from "../../../lib/allowed-mentions";
import {
	designLayout,
	storedDesign,
	textWithMentions,
	type BackgroundCtx,
} from "../../framework";
import { pinbottomOf, updatePinbottom } from "./storage";

const log = logger("pinbottom");

const THROTTLE_MS = 5000;

/** channel id → when its copy was last posted (this process) */
const lastPosted = new Map<string, number>();

/** A setting changed: the next message posts a copy at once. */
export function forgetLastPost(channelId: string): void {
	lastPosted.delete(channelId);
}

type RepostCtx = Pick<BackgroundCtx, "guild" | "guilds" | "discord" | "now">;

/** Posts the channel's pinbottom message again, if it has one; throws if it can't. */
export async function repost(
	ctx: RepostCtx,
	channelId: string,
	fromTimer = false,
): Promise<void> {
	const p = await pinbottomOf(ctx.guild.id, channelId);
	if (!p?.pinBottom) return;
	const last = lastPosted.get(channelId);
	if (last !== undefined && last > ctx.now() - THROTTLE_MS) {
		if (!fromTimer)
			setTimeout(() => {
				repost(ctx, channelId, true).catch((e: unknown) =>
					log.warn("reposting failed", { err: e }),
				);
			}, THROTTLE_MS);
		return;
	}
	lastPosted.set(channelId, ctx.now());
	if (!ctx.guilds.channel(channelId)) return;
	const text = p.pinBottom;
	// what the setter could ping (decided when it was set); older configs: the text was
	// mention-stripped at set time unless the setter had Mention Everyone, so whatever
	// mentions it still has
	const pings = p.pinBottomMentions ?? mentionsIn(text);
	const design = storedDesign(p.pinBottomDesign);
	const sent = await ctx.discord.send(
		channelId,
		design
			? designLayout(design, (t) => textWithMentions(t, pings))
			: { text: textWithMentions(text, pings) },
	);
	if (p.lastestPinBottom)
		await ctx.discord
			.deleteMessages(channelId, [p.lastestPinBottom])
			// deleted already, or no permission: the new copy is remembered all the same
			.catch((e: unknown) =>
				log.warn("deleting the previous copy failed", {
					err: e,
				}),
			);
	await updatePinbottom(ctx.guild.id, channelId, (q) => {
		q.lastestPinBottom = sent.id;
	});
}

/** The message hook: someone (not a bot) sent a message in a server channel. */
export async function onMessage(
	msg: d.GatewayMessageCreateDispatchData,
	ctx: BackgroundCtx | undefined,
): Promise<void> {
	if (!ctx) return;
	try {
		await repost(ctx, msg.channel_id);
	} catch (e) {
		// a channel it can't post in any more must not stop the command
		log.warn("reposting failed", { err: e });
	}
}
