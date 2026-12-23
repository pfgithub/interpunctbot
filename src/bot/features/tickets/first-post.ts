// A ticket's first message after it's posted (messages.ts welcomePost): Close and Claim
// under it (controlsRow), and the message changed in place when the ticket is claimed,
// closed or reopened. Closed, its accent turns grey, a line says who closed it, and Close and
// Claim are disabled; Reopen puts it back. The bot keeps no state of its own: who claimed
// it is in Claim's custom_id, and whether it's closed is whether Close is disabled.

import type { ChannelId, MessageId } from "../../../lib/snowflake";
import { logger } from "../../../observability/log";
import {
	button,
	mention,
	postedRows,
	stripPosition,
	type BackgroundCtx,
	type Catalog,
	type FetchedMessage,
	type Row,
	type Text,
	type View,
} from "../../framework";
import { changedFirstPost } from "./messages";
import type { TicketConfig } from "./storage";

const log = logger("tickets");

/** The custom_ids of Close and Claim (controls.ts's routes); Claim's has who claimed it after. */
export const CLOSE_ID = "TICKET_CLOSE";
export const CLAIM_ID = "TICKET_CLAIM";

/** Close and Claim on a posted first message: which of its own rows they are, and their state. */
function postedControls(
	posted: FetchedMessage,
): { at: number; closed: boolean; claimedBy?: string } | undefined {
	// the buttons' custom_ids as the bot gave them, without their position
	const ids = (json: unknown) => {
		const parts = (json as { components?: unknown[] }).components ?? [];
		return parts.map((c) => {
			const b = c as { custom_id?: unknown; disabled?: unknown };
			return {
				custom_id:
					typeof b.custom_id === "string"
						? stripPosition(b.custom_id)
						: undefined,
				disabled: b.disabled === true,
			};
		});
	};
	const rows = postedRows(posted).map((r) =>
		r.type === "kept" ? ids(r.json) : [],
	);
	const isOf = (prefix: string, id: string | undefined) =>
		id === prefix || !!id?.startsWith(prefix + "|");
	const at = rows.findIndex((r) =>
		r.some((c) => isOf(CLOSE_ID, c.custom_id)),
	);
	if (at < 0) return undefined;
	const close = rows[at]!.find((c) => isOf(CLOSE_ID, c.custom_id));
	const claim = rows[at]!.find((c) => isOf(CLAIM_ID, c.custom_id));
	const claimedBy = claim?.custom_id?.split("|")[1];
	return {
		at,
		closed: !!close?.disabled,
		...(claimedBy ? { claimedBy } : {}),
	};
}

/** What changes on the first message: closed (why, as its line), reopened, or claimed by someone. */
export type FirstPostEvent =
	| { t: "closed"; why: Text }
	| { t: "reopened" }
	| { t: "claimed"; by: string };

/**
 * The ticket's first message as posted, changed for `event` in `t`'s words (the server's):
 * Close and Claim disabled once closed, and enabled again once reopened (changedFirstPost
 * says what else). undefined for a message without them, or one the bot can't read back.
 */
export function firstPostChanged(
	t: Catalog,
	config: TicketConfig,
	posted: FetchedMessage,
	event: FirstPostEvent,
): View | undefined {
	const now = postedControls(posted);
	if (!now) return undefined;
	const claimedBy = event.t === "claimed" ? event.by : now.claimedBy;
	return changedFirstPost(
		t,
		posted,
		{
			row: controlsRow(t, config, {
				closed: event.t === "closed",
				...(claimedBy ? { claimedBy } : {}),
			}),
			at: now.at,
			// the line above them that goes: the closed line on reopening, the older claim
			replaceAbove:
				event.t === "reopened"
					? now.closed
					: event.t === "claimed" && !!now.claimedBy,
		},
		event.t === "closed"
			? {
					t: "closed",
					line: t.tickets.messages.closedLine(event.why),
				}
			: event.t === "claimed"
				? {
						t: "claimed",
						line: t.tickets.messages.claimedBy(
							mention({ user: event.by, ping: false }),
						),
					}
				: { t: "reopened" },
	);
}

/** How many of the channel's oldest messages by the bot are tried as its first message. */
const FIRST_POST_TRIES = 3;

/**
 * The ticket's first message (the one with Close and Claim): `hint` if it's that one, else
 * among the bot's oldest messages of the channel's latest 100. undefined if not found, or if
 * Discord refused to show the messages.
 */
export async function findFirstPost(
	ctx: Pick<BackgroundCtx, "discord" | "guilds">,
	channelId: ChannelId,
	hint?: MessageId,
): Promise<FetchedMessage | undefined> {
	const fetched = async (id: MessageId) => {
		const m = await ctx.discord.fetchMessage(channelId, id);
		return m && postedControls(m) ? m : undefined;
	};
	try {
		if (hint) {
			const m = await fetched(hint);
			if (m) return m;
		}
		const latest = await ctx.discord.messages(channelId, 100);
		const ours = latest
			.filter((m) => m.authorId === ctx.guilds.botUserId)
			.reverse()
			.slice(0, FIRST_POST_TRIES);
		for (const m of ours) {
			const found = await fetched(m.id);
			if (found) return found;
		}
	} catch (e) {
		log.warn("finding the ticket's first message failed", { err: e });
	}
	return undefined;
}

/**
 * Changes the ticket's first message, `posted` (from findFirstPost), for `event`. Best
 * effort: a message Discord won't edit stays as it is.
 */
export async function changeFirstPost(
	ctx: Pick<BackgroundCtx, "discord" | "guildT">,
	channelId: ChannelId,
	config: TicketConfig,
	posted: FetchedMessage,
	event: FirstPostEvent,
): Promise<void> {
	try {
		const view = firstPostChanged(ctx.guildT, config, posted, event);
		if (view) await ctx.discord.edit(channelId, posted.id, view);
	} catch (e) {
		log.warn("changing the ticket's first message failed", { err: e });
	}
}

/**
 * The buttons under a ticket's first message, in `t`'s words (the server's): Close, and Claim
 * when claiming is on (or someone claimed it), both disabled once it's closed. Claim's
 * custom_id carries who claimed it, which changedFirstPost reads back.
 */
export function controlsRow(
	t: Catalog,
	config: TicketConfig,
	state: { closed?: boolean; claimedBy?: string } = {},
): Row<never> {
	const disabled = state.closed ? { disabled: true } : {};
	return [
		button({
			label: t.tickets.controls.close,
			emoji: "🗑️",
			style: "danger",
			customId: CLOSE_ID,
			...disabled,
		}),
		...(config.claiming || state.claimedBy
			? [
					button({
						label: t.tickets.controls.claim,
						emoji: "📝",
						style: "secondary",
						customId: state.claimedBy
							? `${CLAIM_ID}|${state.claimedBy}`
							: CLAIM_ID,
						...disabled,
					}),
				]
			: []),
	];
}
