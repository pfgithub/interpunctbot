// Posting the pinbottom message again after someone else's message (or when it's set), and deleting the
// previous copy: at most once every 5 seconds per channel; a message in the meantime
// posts it once the 5 seconds are over. The 5 seconds are a timer, not a comparison of
// clock times, so tests that shorten timers (useBot timerScale) shorten them too.

import type * as d from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { mentionsIn } from "../../../lib/allowed-mentions";
import {
	designLayout,
	storedDesign,
	textWithMentions,
	type BackgroundCtx,
} from "../../framework";
import { loadPinbottom, updatePinbottom } from "./storage";

const log = logger("pinbottom");

const THROTTLE_MS = 5000;

/**
 * channel id → the 5 seconds after its last copy (this process); `again`: a message came
 * meanwhile, so the window's end posts a copy
 */
const windows = new Map<string, { timer: NodeJS.Timeout; again?: RepostCtx }>();

/** A setting changed: the next message posts a copy at once. */
export function forgetLastPost(channelId: string): void {
	const w = windows.get(channelId);
	if (w) clearTimeout(w.timer);
	windows.delete(channelId);
}

type RepostCtx = Pick<BackgroundCtx, "guild" | "guilds" | "discord">;

/** Posts the channel's pinbottom message again, if it has one; throws if it can't. */
export async function repost(ctx: RepostCtx, channelId: string): Promise<void> {
	const p = await loadPinbottom(ctx.guild.id, channelId);
	if (!p?.message) return;
	const open = windows.get(channelId);
	if (open) {
		open.again = ctx;
		return;
	}
	const window: { timer: NodeJS.Timeout; again?: RepostCtx } = {
		timer: setTimeout(() => {
			windows.delete(channelId);
			if (window.again)
				repost(window.again, channelId).catch((e: unknown) =>
					log.warn("reposting failed", { err: e }),
				);
		}, THROTTLE_MS),
	};
	windows.set(channelId, window);
	if (!ctx.guilds.channel(channelId)) return;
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
	if (p.lastCopy)
		await ctx.discord
			.deleteMessages(channelId, [p.lastCopy])
			// deleted already, or no permission: the new copy is remembered all the same
			.catch((e: unknown) =>
				log.warn("deleting the previous copy failed", {
					err: e,
				}),
			);
	await updatePinbottom(ctx.guild.id, channelId, (q) => {
		q.lastCopy = sent.id;
	});
}

/** The message hook: someone (not a bot) sent a message in a server channel. */
export async function repostAfterMessage(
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
