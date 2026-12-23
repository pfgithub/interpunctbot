// What a command, route or element answers with. The framework sends it the way the
// surface needs (interactions.ts for slash commands, buttons and modals; text.ts for text
// commands); handlers never send their own answer.
//
// Effects other than the answer (messages to other channels, database writes) are awaited
// calls on the ctx inside the handler.

import type { ChannelId, MessageId } from "../../lib/snowflake";
import { UserError } from "./errors";
import { raw, Text } from "./markup";
import type { MarkdownLike, TextLike } from "./i18n";
import { Modal, message, type Button } from "./message";
import type { View } from "./view";
import { Plain } from "./i18n";

export type Visibility = "public" | "private";

/**
 * A reply's marker: the emoji before the text, and on text commands the reaction on the user's message when the
 * reply alerts. Unlike `fail`, an "error" reply ignores the server's `commandErrors`.
 */
export type Tone = "success" | "warning" | "error";

/** Where a reply was posted. */
export type Sent = { channelId: ChannelId; messageId: MessageId };

export type Response =
	/**
	 * a new message (an interaction reply, or a reply in the channel for text commands).
	 * `onSent` runs once it's posted, e.g. to edit it later: for a text command's reply, and
	 * for a public interaction reply when Discord says where it went (a private one never).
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
			deleteAfterMs?: number;
			/**
			 * text commands only: posted as it is, without the author's mention, as a reply
			 * to the command's message that doesn't ping (or to the message the view replies
			 * to): for a server's own text, like a saved reply
			 */
			asIs?: boolean;
			/**
			 * a form's answer that saved what was typed, problems and all: a warning tone
			 * then isn't a refusal, so it gets no "Keep editing" (elements/forms.ts)
			 */
			saved?: true;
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
	 * send `answer` now, then do `rest` (work the user shouldn't wait for, like a game
	 * played in the channel after /play is answered); an error in `rest` is answered and
	 * reported as one in the handler would be
	 */
	| { kind: "answerFirst"; answer: Response; rest: () => Promise<void> }
	/**
	 * a long job that shows how far it has got: `first` at once (in place of the pressed
	 * message on a button, else a new message, `visibility` as for a reply), `work`'s
	 * `show` edits it, and what `work` returns replaces it (progress())
	 */
	| {
			kind: "progress";
			first: View;
			visibility: Visibility;
			work: (show: (view: View) => Promise<void>) => Promise<View>;
			/**
			 * text commands only: `work` deletes the command's message, so the answer
			 * starts with the author's mention instead of replying to it
			 */
			commandDeleted?: true;
			/** text commands only: where the first message went, e.g. to delete it later */
			onSent?: (sent: Sent) => Promise<void>;
	  }
	/**
	 * warnings, each its own message with the warning marker, then the answer; on
	 * interactions the answer is a followup
	 */
	| { kind: "warned"; warnings: readonly Text[]; response: Response };

export function reply(
	content: View | TextLike,
	opts: {
		visibility?: Visibility;
		tone?: Tone;
		onSent?: (sent: Sent) => Promise<void>;
		deleteAfterMs?: number;
		asIs?: boolean;
		saved?: true;
	} = {},
): Extract<Response, { kind: "reply" }> {
	return {
		kind: "reply",
		message: isView(content) ? content : message(content),
		visibility: opts.visibility ?? "public",
		tone: opts.tone,
		...(opts.onSent && { onSent: opts.onSent }),
		...(opts.saved && { saved: opts.saved }),
		...(opts.deleteAfterMs !== undefined && {
			deleteAfterMs: opts.deleteAfterMs,
		}),
		...(opts.asIs && { asIs: true }),
	};
}

export function update(content: View | TextLike): Response {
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

export const noAnswer: Response = { kind: "none" };

export function answerFirst(
	answer: Response,
	rest: () => Promise<void>,
): Response {
	return { kind: "answerFirst", answer, rest };
}

/**
 * A long job's message: `first` now, then what `work` shows as it goes (each `show` edits
 * it), then its result. On a button it's the pressed message; on a command a new one,
 * private or public (`visibility`); a text command's is a reply, edited as it goes.
 * `commandDeleted`: on a text command, `work` deletes the command's message (purge), so
 * the answer names the author instead of replying to it. `onSent`: on a text command,
 * where the first message went.
 */
export function progress(
	first: View,
	work: (show: (view: View) => Promise<void>) => Promise<View>,
	visibility: Visibility = "public",
	opts: {
		commandDeleted?: boolean;
		onSent?: (sent: Sent) => Promise<void>;
	} = {},
): Response {
	return {
		kind: "progress",
		first,
		visibility,
		work,
		...(opts.commandDeleted && { commandDeleted: true }),
		...(opts.onSent && { onSent: opts.onSent }),
	};
}

/**
 * `response`, after a message for each warning; without warnings, `response` itself.
 */
export function withWarnings(
	warnings: readonly MarkdownLike[],
	response: Response,
): Response {
	if (!warnings.length) return response;
	return {
		kind: "warned",
		// eslint-disable-next-line local/no-unlocalized-text -- an Unlocalized string is markdown as written
		warnings: warnings.map((w) => (typeof w === "string" ? raw(w) : w)),
		response,
	};
}

/**
 * A warning only the presser sees: what they did can't be done as it is, and why.
 */
export function warning(
	text: MarkdownLike,
): Extract<Response, { kind: "reply" }> {
	// eslint-disable-next-line local/no-unlocalized-text -- an Unlocalized string is markdown as written
	return reply(typeof text === "string" ? raw(text) : text, {
		visibility: "private",
		tone: "warning",
	});
}

/**
 * A form's warning for what it saved as typed, problems and all (plans/framework.md,
 * Modals): only the presser sees it, and it gets no "Keep editing".
 */
export function savedWarning(
	text: MarkdownLike,
): Extract<Response, { kind: "reply" }> {
	return { ...warning(text), saved: true };
}

/**
 * An error the user can fix, private on interactions; on text commands it follows the
 * server's `commandErrors`. `buttons` lead on from it (Help, Open …), at most 5.
 */
export function fail(
	text: TextLike,
	buttons: readonly (Button<never> | undefined)[] = [],
): Extract<Response, { kind: "error" }> {
	return {
		kind: "error",
		error: new UserError(
			text,
			buttons.filter((b) => b !== undefined),
		),
	};
}

/**
 * What a handler answered; a thrown UserError is an error response. A handler that may not
 * answer (undefined: a text fallback that isn't for this message) gives undefined.
 */
export async function handlerResponse<R extends Response | undefined>(
	fn: () => R | Promise<R>,
): Promise<R | Extract<Response, { kind: "error" }>> {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof UserError) return { kind: "error", error: e };
		throw e;
	}
}

function isView(v: View | TextLike): v is View {
	return (
		typeof v === "object" && !(v instanceof Text) && !(v instanceof Plain)
	);
}
