// Sending a handler's Response as the interaction's answer: the initial response, then
// followups or edits of it.

import * as d from "discord-api-types/v10";
import { MAX_CONTENT } from "../limits";
import type { Surface } from "../context";
import { MARKERS, interactionErrorText } from "../errors";
import { message, wireFiles, wireMessage, type WireFile } from "../message";
import { raw, splitText, type Text } from "../markup";
import { markdownField } from "../wire-text";
import { wireModal } from "../modal";
import { handlerResponse, reply, type Response } from "../response";
import { isLayout, prefixView, wireView, type View } from "../view";
import type { ChannelId, MessageId } from "../../../lib/snowflake";

/**
 * Answers one interaction (src/bot/interactions/responder.ts): the first sendRaw is
 * the initial response, later ones become followups or edits of it, and it defers by
 * itself if nothing answered within ~2 s.
 */
export interface Responder {
	/**
	 * `files`: uploads, sent as multipart with the response. Resolves to the message sent
	 * or edited when Discord says which (a public reply or update), else undefined.
	 */
	sendRaw(
		value: d.APIInteractionResponse,
		files?: WireFile[],
	): Promise<SentMessage | undefined>;
	startAutoDefer(): void;
	finish(): Promise<void>;
}

/** A message an interaction's answer sent, as Discord answers with it. */
export type SentMessage = { id: string; channel_id: string };

export function ephemeral(content: Text): d.APIInteractionResponse {
	return {
		type: d.InteractionResponseType.ChannelMessageWithSource,
		data: {
			...markdownField("content", content),
			flags: d.MessageFlags.Ephemeral,
			allowed_mentions: { parse: [] },
		},
	};
}

/**
 * A view's JSON with `extraFlags` (ephemeral) added to its own; `edit`: it replaces a
 * message (a layout then clears a legacy message's content and embeds).
 */
function messageData(v: View, extraFlags?: number, edit = false) {
	if (v.replyTo)
		throw new Error(
			"replyTo: an interaction answer can't reply to a message",
		);
	const json = wireView(v, { edit });
	const flags = (json.flags ?? 0) | (extraFlags ?? 0);
	// an edit's layout has content: null (WireLayoutEdit), which Discord takes but
	// discord-api-types' callback data doesn't allow
	return {
		...json,
		flags: flags || undefined,
	} as d.APIInteractionResponseCallbackData;
}

function filesOf(v: View): WireFile[] | undefined {
	const files = wireFiles(v);
	return files.length ? files : undefined;
}

/**
 * Whether updating the interaction's message with `v` turns a legacy message into a
 * layout (the update then clears its content and embeds, as Discord requires). A layout
 * can never become a legacy message again, so an update that tries throws before
 * anything is sent.
 */
function upgradesMessage(i: d.APIInteraction, v: View): boolean {
	const flags = "message" in i && i.message ? (i.message.flags ?? 0) : 0;
	const v2 = (flags & d.MessageFlags.IsComponentsV2) !== 0;
	if (v2 && !isLayout(v))
		throw new Error(
			"update: a components v2 message can't become a legacy message (Discord refuses it); render a layout",
		);
	return !v2 && isLayout(v);
}

/**
 * A reply, as one message or (longer than a message takes) split at newlines like a text
 * reply: the first part with everything else (embeds, buttons, files), the rest as
 * followups.
 */
async function sendReply(
	responder: Responder,
	r: Extract<Response, { kind: "reply" }>,
): Promise<void> {
	if (r.deleteAfterMs !== undefined)
		throw new Error("deleteAfterMs is for text command replies");
	// a tone puts its marker before the text
	const shown = r.tone
		? // eslint-disable-next-line local/no-unlocalized-text -- an emoji and a space
			prefixView(r.message, raw(MARKERS[r.tone][0] + " "))
		: r.message;
	// longer than a message takes: split at newlines like a text reply, the first
	// part with everything else (embeds, buttons, files), the rest as followups
	const text = isLayout(shown) ? undefined : shown.text;
	const parts =
		text && !isLayout(shown)
			? splitText(text, MAX_CONTENT).map((part, n): View =>
					n === 0
						? { ...shown, text: part }
						: { text: part, silent: shown.silent },
				)
			: [shown];
	let first: SentMessage | undefined;
	for (const part of parts) {
		const sent = await responder.sendRaw(
			{
				type: d.InteractionResponseType.ChannelMessageWithSource,
				data: messageData(
					part,
					r.visibility === "private"
						? d.MessageFlags.Ephemeral
						: undefined,
				),
			},
			filesOf(part),
		);
		first ??= sent || undefined;
	}
	// Discord says where only a public reply went (interactions/responder.ts)
	if (r.onSent && first)
		await r.onSent({
			channelId: first.channel_id as ChannelId,
			messageId: first.id as MessageId,
		});
}

export async function sendResponse(
	responder: Responder,
	r: Response,
	surface: Surface,
	i: d.APIInteraction,
	/** a form, as it is sent: kept, so a refused submit can open it again (elements/forms.ts) */
	keep: (
		modal: d.APIModalInteractionResponseCallbackData,
	) => Promise<d.APIModalInteractionResponseCallbackData> = (m) =>
		Promise.resolve(m),
): Promise<void> {
	const T = d.InteractionResponseType;
	// what was sent isn't needed here (sendReply reads it for onSent)
	const sendRaw = async (...a: Parameters<Responder["sendRaw"]>) => {
		await responder.sendRaw(...a);
	};
	const flags = (visibility: "public" | "private") =>
		visibility === "private" ? d.MessageFlags.Ephemeral : undefined;
	const onMessage =
		surface === "component" ||
		(surface === "modal" && "message" in i && i.message !== undefined);
	switch (r.kind) {
		case "reply":
			return await sendReply(responder, r);
		case "update":
			if (!onMessage) throw new Error("update: not from a message");
			return await sendRaw(
				{
					type: T.UpdateMessage,
					data: messageData(
						r.message,
						undefined,
						upgradesMessage(i, r.message),
					),
				},
				filesOf(r.message),
			);
		case "modal":
			if (surface === "modal")
				throw new Error("a modal can't open a modal");
			return await sendRaw({
				type: T.Modal,
				data: await keep(wireModal(r.modal)),
			});
		case "defer":
			await sendRaw({
				type: T.DeferredChannelMessageWithSource,
				data: { flags: flags(r.visibility) },
			});
			return await sendResponse(
				responder,
				await handlerResponse(r.later),
				surface,
				i,
				keep,
			);
		case "warned":
			for (const w of r.warnings)
				await sendResponse(
					responder,
					reply(message(w), { tone: "warning" }),
					surface,
					i,
					keep,
				);
			return await sendResponse(responder, r.response, surface, i, keep);
		case "none":
			if (!onMessage) throw new Error("none: only for buttons");
			return await sendRaw({ type: T.DeferredMessageUpdate });
		case "answerFirst":
			await sendResponse(responder, r.answer, surface, i, keep);
			return await r.rest();
		case "progress": {
			// the first answer: the pressed message, or a new one; after it, each update
			// edits the interaction's message (the responder's edit of @original)
			await sendResponse(
				responder,
				onMessage
					? { kind: "update", message: r.first }
					: reply(r.first, { visibility: r.visibility }),
				surface,
				i,
				keep,
			);
			const edit = (v: View) =>
				sendRaw(
					{
						type: T.UpdateMessage,
						data: messageData(v, undefined, isLayout(v)),
					},
					filesOf(v),
				);
			return await edit(await r.work(edit));
		}
		case "error":
			return await sendRaw({
				type: T.ChannelMessageWithSource,
				data: {
					...wireMessage(
						message(
							interactionErrorText(r.error.text),
							r.error.rows,
						),
					),
					flags: d.MessageFlags.Ephemeral,
				},
			});
	}
}
