// Interaction latency, measured in the edge because it sees both ends: an
// INTERACTION_CREATE arrives on a shard (./gateway.ts), and later the bot's initial
// response, POST /interactions/:id/:token/callback, passes through the REST proxy
// (./rest-proxy.ts). Nothing in the bot has to report it.
//
// Holds only interaction ids and arrival times, and each interaction's token and channel
// (the policy caps pings per channel, ./policy.ts), for at most 15 minutes (the interaction
// token's lifetime); metrics carry the interaction type and response type, never ids.

import { performance } from "node:perf_hooks";
import {
	ApplicationCommandType,
	InteractionResponseType,
	InteractionType,
	RESTJSONErrorCodes,
} from "discord-api-types/v10";
import * as metrics from "./edge-metrics";
import { MINUTE } from "../lib/time-units";

/** How long an interaction can still be answered; after that it counts as unanswered. */
const MAX_AGE_MS = 15 * MINUTE;
/** Interactions followed at once: past this, new ones aren't measured, and the oldest token's channel is forgotten. */
const MAX_PENDING = 20_000;

/**
 * The metric label for an interaction callback type: discord-api-types' name for it in
 * snake_case ("DeferredMessageUpdate" → "deferred_message_update"), or "other".
 */
function responseLabel(type: unknown): string {
	const name =
		typeof type === "number" ? InteractionResponseType[type] : undefined;
	return name === undefined
		? "other"
		: name.replace(/(?<=[a-z])(?=[A-Z])/g, "_").toLowerCase();
}

/** The metric label for an INTERACTION_CREATE payload's type. */
export function interactionKind(d: unknown): string {
	const i = d as { type?: unknown; data?: { type?: unknown } } | null;
	switch (i?.type) {
		case InteractionType.ApplicationCommand:
			// the others are the user and message context menus
			return i.data?.type === ApplicationCommandType.ChatInput
				? "slash"
				: "context_menu";
		case InteractionType.MessageComponent:
			return "component";
		case InteractionType.ApplicationCommandAutocomplete:
			return "autocomplete";
		case InteractionType.ModalSubmit:
			return "modal";
		default:
			return "other";
	}
}

export class InteractionTracker {
	private pending = new Map<string, { at: number; kind: string }>();
	/** by interaction token: the channel it was used in */
	private channels = new Map<string, { at: number; channel: string }>();

	constructor(private now: () => number = () => performance.now()) {}

	/** An INTERACTION_CREATE arrived (its `d`). */
	received(d: unknown): void {
		const i = d as {
			id?: unknown;
			token?: unknown;
			channel_id?: unknown;
			channel?: { id?: unknown };
		} | null;
		const channel = i?.channel_id ?? i?.channel?.id;
		if (typeof i?.token === "string" && typeof channel === "string") {
			// full: forget the oldest (a Map keeps insertion order), so a burst can't leave
			// new interactions without a channel (their pings would count per token instead)
			if (this.channels.size >= MAX_PENDING) {
				const oldest = this.channels.keys().next();
				if (!oldest.done) this.channels.delete(oldest.value);
			}
			this.channels.set(i.token, { at: this.now(), channel });
		}
		const id = i?.id;
		if (typeof id !== "string" || this.pending.size >= MAX_PENDING) return;
		this.pending.set(id, { at: this.now(), kind: interactionKind(d) });
	}

	/** The channel the interaction with this token was used in, while it can be answered. */
	channelOf(token: string): string | undefined {
		return this.channels.get(token)?.channel;
	}

	/**
	 * Discord answered the initial response for interaction `id`: `callbackType` is the
	 * body's `type`, `code` Discord's error code if it refused.
	 */
	responded(
		id: string,
		answer: { callbackType: unknown; status: number; code: unknown },
	): void {
		const { callbackType, status, code } = answer;
		const p = this.pending.get(id);
		if (!p) return; // not seen on the gateway (or answered twice)
		this.pending.delete(id);
		const response = responseLabel(callbackType);
		let result: string;
		if (status >= 200 && status < 300) result = "ok";
		else if (code === RESTJSONErrorCodes.UnknownInteraction)
			result = "unknown_interaction";
		else if (
			code === RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged
		)
			result = "already_acknowledged";
		else result = "error";
		metrics.interactions.inc({ type: p.kind, result });
		if (result === "ok")
			metrics.interactionResponse.observe(
				{ type: p.kind, response },
				(this.now() - p.at) / 1000,
			);
	}

	/** The policy refused the initial response for interaction `id` (it never reached Discord). */
	refused(id: string): void {
		const p = this.pending.get(id);
		if (!p) return;
		this.pending.delete(id);
		metrics.interactions.inc({ type: p.kind, result: "refused" });
	}

	/** Interactions nobody answered within 15 minutes are counted and forgotten. */
	sweep(): void {
		const cutoff = this.now() - MAX_AGE_MS;
		for (const [id, p] of this.pending) {
			if (p.at > cutoff) break; // insertion order: the rest are newer
			this.pending.delete(id);
			metrics.interactions.inc({ type: p.kind, result: "unanswered" });
		}
		for (const [token, c] of this.channels) {
			if (c.at > cutoff) break;
			this.channels.delete(token);
		}
	}
}
