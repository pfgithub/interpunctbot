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
import { loadPinbottom, updatePinbottom, type Pinbottom } from "./storage";
import type { ChannelId } from "../../../lib/snowflake";

const log = logger("pinbottom");

const THROTTLE_MS = 5000;

/**
 * The 5 seconds after a channel's last copy (this process). It ends once they are over and
 * the copy has landed, so the next copy never goes before the last one is stored; `again`:
 * a message came meanwhile, so its end posts a copy.
 */
type Window = {
	timer: NodeJS.Timeout;
	timeUp: boolean;
	posting: boolean;
	again?: RepostCtx;
};
/** channel id → its window */
const windows = new Map<ChannelId, Window>();

/** Ends `window` once its time is up and its copy has landed; posts again if asked. */
function endWhenDone(channelId: ChannelId, window: Window): void {
	if (!window.timeUp || window.posting) return;
	if (windows.get(channelId) !== window) return; // forgotten meanwhile
	windows.delete(channelId);
	if (window.again)
		repost(window.again, channelId).catch((e: unknown) =>
			log.warn("reposting failed", { err: e }),
		);
}

/** A setting changed: the next message posts a copy at once. */
export function forgetLastPost(channelId: ChannelId): void {
	const w = windows.get(channelId);
	if (w) clearTimeout(w.timer);
	windows.delete(channelId);
}

type RepostCtx = Pick<BackgroundCtx, "guild" | "guilds" | "discord">;

/**
 * Posts the channel's pinbottom message again, if it has one, and deletes the previous copy;
 * throws if it can't post.
 */
export async function repost(
	ctx: RepostCtx,
	channelId: ChannelId,
): Promise<void> {
	const p = await loadPinbottom(ctx.guild.id, channelId);
	if (!p?.message) return;
	const open = windows.get(channelId);
	if (open) {
		open.again = ctx;
		return;
	}
	const window: Window = {
		timer: setTimeout(() => {
			window.timeUp = true;
			endWhenDone(channelId, window);
		}, THROTTLE_MS),
		timeUp: false,
		posting: true,
	};
	windows.set(channelId, window);
	try {
		await postCopy(ctx, channelId, { ...p, message: p.message });
	} finally {
		window.posting = false;
		endWhenDone(channelId, window);
	}
}

/** Posts a copy of `p`, deletes the previous one and remembers the new one. */
async function postCopy(
	ctx: RepostCtx,
	channelId: ChannelId,
	p: Pinbottom & { message: string },
): Promise<void> {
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
	// a copy that lands after the message was stopped (Stop came while it was on its way)
	// is deleted again
	const stillOn = await updatePinbottom(ctx.guild.id, channelId, (q) => {
		if (!q.message) return false;
		q.lastCopy = sent.id;
		return true;
	});
	if (!stillOn)
		await ctx.discord
			.deleteMessages(channelId, [sent.id])
			.catch((e: unknown) =>
				log.warn("deleting a copy posted after Stop failed", {
					err: e,
				}),
			);
}

/** The message hook: someone (not a bot) sent a message in a server channel. */
export async function repostAfterMessage(
	msg: d.GatewayMessageCreateDispatchData,
	ctx: BackgroundCtx | undefined,
): Promise<void> {
	if (!ctx) return;
	try {
		// the gateway's message: its channel id enters here
		await repost(ctx, msg.channel_id as ChannelId);
	} catch (e) {
		// a channel it can't post in any more must not stop the command
		log.warn("reposting failed", { err: e });
	}
}
