// What a command, route or element answers with. The framework sends it the way the
// surface needs (interactions.ts for slash commands, buttons and modals; text.ts for text
// commands); handlers never send their own answer.
//
// Effects other than the answer (messages to other channels, database writes) are awaited
// calls on the ctx inside the handler.

import { UserError } from "./errors";
import { Modal, Text, message } from "./message";
import type { View } from "./view";

export type Visibility = "public" | "private";

/**
 * A reply's marker, as the old router's Info.success / Info.warn: the emoji before the
 * text, and on text commands the reaction on the user's message when the reply alerts.
 */
export type Tone = "success" | "warning";

/** Where a reply was posted. */
export type Sent = { channelId: string; messageId: string };

export type Response =
	/**
	 * a new message (an interaction reply, or a reply in the channel for text commands).
	 * `onSent` runs once it's posted (text commands only: an interaction answer has no
	 * message id here), e.g. to edit it later.
	 */
	| {
			kind: "reply";
			message: View;
			visibility: Visibility;
			tone?: Tone;
			onSent?: (sent: Sent) => Promise<void>;
			/**
			 * text commands only: the reply is deleted this many ms after it's sent (for a
			 * quick look, as quote lists' `quickread`)
			 */
			deleteAfter?: number;
	  }
	/**
	 * edit the message the button is on; a layout may replace a legacy message, not the
	 * other way round (Discord refuses it: an error before anything is sent)
	 */
	| { kind: "update"; message: View }
	| { kind: "modal"; modal: Modal }
	/**
	 * answer "thinking…" now, the real answer when `later` resolves (not named `then`:
	 * a Response must not look like a promise to `await`)
	 */
	| {
			kind: "defer";
			visibility: Visibility;
			later: () => Promise<Response>;
	  }
	/** acknowledge a button press without answering; a text command doesn't reply */
	| { kind: "none" }
	| { kind: "error"; error: UserError }
	/**
	 * several messages in order, e.g. warnings before a confirmation: on interactions the
	 * first answers and the others are followups; on text, each is a reply
	 */
	| { kind: "replies"; replies: readonly Message[] };

/** A response that is one message. */
type Message = Extract<Response, { kind: "reply" | "error" }>;

export function reply(
	content: View | Text | string,
	opts: {
		visibility?: Visibility;
		tone?: Tone;
		onSent?: (sent: Sent) => Promise<void>;
		deleteAfter?: number;
	} = {},
): Extract<Response, { kind: "reply" }> {
	return {
		kind: "reply",
		message: isView(content) ? content : message(content),
		visibility: opts.visibility ?? "public",
		tone: opts.tone,
		...(opts.onSent && { onSent: opts.onSent }),
		...(opts.deleteAfter !== undefined && {
			deleteAfter: opts.deleteAfter,
		}),
	};
}

export function update(content: View | Text | string): Response {
	return {
		kind: "update",
		message: isView(content) ? content : message(content),
	};
}

export function openModal(modal: Modal): Response {
	return { kind: "modal", modal };
}

export function defer(
	visibility: Visibility,
	later: () => Promise<Response>,
): Response {
	return { kind: "defer", visibility, later };
}

export const none: Response = { kind: "none" };

/** `messages` in order (none: an error). */
export function replies(...messages: Message[]): Response {
	if (messages.length === 0) throw new Error("replies: no messages");
	return messages.length === 1
		? messages[0]
		: { kind: "replies", replies: messages };
}

export function fail(
	text: string | Text,
): Extract<Response, { kind: "error" }> {
	return { kind: "error", error: new UserError(text) };
}

/** What a handler answered; a thrown UserError is an error response. */
export async function handlerResponse(
	fn: () => Response | Promise<Response>,
): Promise<Response> {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof UserError) return { kind: "error", error: e };
		throw e;
	}
}

function isView(v: View | Text | string): v is View {
	return typeof v === "object" && !(v instanceof Text);
}
