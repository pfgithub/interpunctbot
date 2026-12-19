// Posting the pinbottom message again after someone else's message (or when it's set), and deleting the
// previous copy: at most once per the channel's wait (5 seconds unless it chose another);
// a message in the meantime posts it once the wait is over. The wait is a timer, not a
// comparison of clock times, so tests that shorten timers (useBot timerScale) shorten it too.

import {
	userMarkdown,
	type MessagePayload,
	designLayout,
	storedDesign,
	textWithMentions,
	type BackgroundCtx,
	cantPostIn,
	unpostable,
} from "../../framework";
import { logger } from "../../../observability/log";
import { mentionsIn } from "../../../lib/allowed-mentions";
import {
	loadPinbottom,
	updatePinbottom,
	waitOf,
	type Pinbottom,
} from "./storage";
import type { ChannelId, MessageId } from "../../../lib/snowflake";
import { RESTJSONErrorCodes } from "discord-api-types/v10";
import { discordErrorCode } from "../../../lib/discord-errors";

const log = logger("pinbottom");

/**
 * The wait after a channel's last copy (this process). It ends once they are over and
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

type RepostCtx = Pick<BackgroundCtx, "guild" | "guilds" | "discord" | "t">;

/**
 * Whether the channel's message can't be posted, as the panel shows (panel.ts): its text
 * can't be, it was saved by someone who can't send messages there, or I can't (cantPostIn).
 */
function held(
	ctx: RepostCtx,
	channelId: ChannelId,
	p: Pinbottom & { message: string },
): boolean {
	return (
		!!p.setterCantPost ||
		!!unpostable(ctx.t, p.message, !!storedDesign(p.design)) ||
		!!cantPostIn(ctx, channelId)
	);
}

/**
 * Posts the channel's pinbottom message again, if it has one that can be posted, and deletes
 * the previous copy; throws if it can't post.
 */
export async function repost(
	ctx: RepostCtx,
	channelId: ChannelId,
): Promise<void> {
	const p = await loadPinbottom(ctx.guild.id, channelId);
	if (!p?.message || held(ctx, channelId, { ...p, message: p.message }))
		return;
	const open = windows.get(channelId);
	if (open) {
		open.again = ctx;
		return;
	}
	const window: Window = {
		timer: setTimeout(
			() => {
				window.timeUp = true;
				endWhenDone(channelId, window);
			},
			waitOf(p) * 1000,
		),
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
			? designLayout(design, (t) =>
					textWithMentions(userMarkdown(t), pings),
				)
			: { text: textWithMentions(userMarkdown(text), pings) },
	);
	// the new copy is remembered all the same
	if (p.lastCopy)
		await deleteCopy(ctx, channelId, p.lastCopy, "the previous copy");
	// a copy that lands after the message was stopped (Stop came while it was on its way)
	// is deleted again
	const stillOn = await updatePinbottom(ctx.guild.id, channelId, (q) => {
		if (!q.message) return false;
		q.lastCopy = sent.id;
		return true;
	});
	if (!stillOn)
		await deleteCopy(ctx, channelId, sent.id, "a copy posted after Stop");
}

/**
 * Deletes a copy, whatever comes of it: one deleted already (by hand, or the channel with
 * it) is logged for debugging, a refusal as a warning.
 */
export async function deleteCopy(
	ctx: Pick<BackgroundCtx, "discord">,
	channelId: ChannelId,
	messageId: MessageId,
	what: string,
): Promise<void> {
	try {
		await ctx.discord.deleteMessages(channelId, [messageId]);
	} catch (e) {
		const error = discordErrorCode(e);
		if (
			error === RESTJSONErrorCodes.UnknownMessage ||
			error === RESTJSONErrorCodes.UnknownChannel
		)
			log.debug("copy gone already", { what });
		else log.warn("deleting a copy failed", { what, err: e });
	}
}

/** The message hook: someone (not a bot) sent a message in a server channel. */
export async function repostAfterMessage(
	msg: MessagePayload,
	ctx: BackgroundCtx | undefined,
): Promise<void> {
	if (!ctx) return;
	try {
		// the gateway's message: its channel id enters here
		await repost(ctx, msg.channel_id);
	} catch (e) {
		// a hook's failure must not stop the message's command, which runs after the hooks
		log.warn("reposting failed", { err: e });
	}
}
