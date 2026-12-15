// Interaction latency, measured in the edge because it sees both ends: an
// INTERACTION_CREATE arrives on a shard (./gateway.ts), and later the bot's initial
// response, POST /interactions/:id/:token/callback, passes through the REST proxy
// (./rest-proxy.ts). Nothing in the bot's command frameworks has to report it.
//
// Holds only interaction ids and arrival times, for at most 15 minutes (the interaction
// token's lifetime); metrics carry the interaction type and response type, never ids.

import { performance } from "node:perf_hooks";
import {
	ApplicationCommandType,
	InteractionResponseType,
	InteractionType,
	RESTJSONErrorCodes,
} from "discord-api-types/v10";
import * as metrics from "./edge-metrics";

/** How long an interaction can still be answered; after that it counts as unanswered. */
const MAX_AGE_MS = 15 * 60_000;
/** Interactions followed at once; past this, new ones aren't measured. */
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

	constructor(private now: () => number = () => performance.now()) {}

	/** An INTERACTION_CREATE arrived (its `d`). */
	received(d: unknown): void {
		const id = (d as { id?: unknown } | null)?.id;
		if (typeof id !== "string" || this.pending.size >= MAX_PENDING) return;
		this.pending.set(id, { at: this.now(), kind: interactionKind(d) });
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
	}
}
