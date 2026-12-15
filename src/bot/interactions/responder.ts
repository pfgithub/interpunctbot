// Responds to an interaction: the one place that sends its initial response, so nothing
// can answer twice or too late (src/bot/framework/interactions.ts uses it).

import * as d from "discord-api-types/v10";
import type { RawFile } from "@discordjs/rest";
import type { Bot } from "../app";
import { reportBackgroundFailure } from "../../observability/background";
import { logger } from "../../observability/log";
import { discordErrorCode } from "../../lib/discord-errors";
import { snowflakeTime } from "../../lib/snowflake";
import { interactionErrorText } from "../framework/errors";
import type { Responder } from "../framework/interactions";
import { raw } from "../framework/message";

const log = logger("interactions");

// Interaction responses are raw REST calls, which have no allowed_mentions default:
// default to no pings. A response that should ping sets its own.
function withNoPingsDefault<T>(body: T): T {
	if (body == null || typeof body !== "object") return body;
	if ("allowed_mentions" in body) return body;
	return { ...body, allowed_mentions: { parse: [] } };
}
function responseWithNoPingsDefault<
	T extends { type: d.InteractionResponseType; data?: unknown },
>(value: T): T {
	if (
		value.type !== d.InteractionResponseType.ChannelMessageWithSource &&
		value.type !== d.InteractionResponseType.UpdateMessage
	)
		return value;
	if (value.data == null) return value;
	return { ...value, data: withNoPingsDefault(value.data) };
}

type InteractionResponse =
	d.APIInteractionResponse | d.APIModalInteractionResponse;

/** The initial response to an interaction: Discord accepts exactly one, within 3 s. */
type InitialResponse = {
	type: d.InteractionResponseType;
	ephemeral: boolean;
	/** Sent by the "answer within 3 s" safeguard, not by a handler. */
	auto: boolean;
	/** Resolves to whether Discord took it. */
	done: Promise<boolean>;
	/** A deferred reply (type 5) whose "thinking…" message was since replaced (edited or deleted). */
	originalFilled: boolean;
};

/** Defer an unanswered interaction this long after we got it (Discord's limit is 3 s from its creation). */
const AUTO_DEFER_AFTER_RECEIVED_MS = 2000;
const AUTO_DEFER_AFTER_CREATED_MS = 2500;

function isEphemeralResponse(value: InteractionResponse): boolean {
	const data =
		"data" in value
			? (value.data as { flags?: number } | undefined)
			: undefined;
	return ((data?.flags ?? 0) & d.MessageFlags.Ephemeral) !== 0;
}

/**
 * Responds to one interaction. Discord takes exactly one initial response
 * (a second one fails with "Interaction has already been acknowledged") and only
 * within 3 s ("Unknown interaction" after). This class is the only place that
 * sends it: the first sendRaw() is the initial response, and everything after it
 * becomes what Discord allows then: a followup message, or an edit of the
 * deferred/original message. So no handler, error path or timer can ack twice.
 */
export class InteractionResponder implements Responder {
	rawInteraction: d.APIInteraction | d.APIModalSubmitInteraction;
	private initial: InitialResponse | null = null;
	/** A handler has responded (the safeguard's defer doesn't count). */
	private answered = false;
	private autoDeferTimer: NodeJS.Timeout | undefined;

	constructor(
		private readonly rest: Bot["rest"],
		rawInteraction: d.APIInteraction | d.APIModalSubmitInteraction,
	) {
		this.rawInteraction = rawInteraction;
	}

	async sendRaw(
		value: InteractionResponse,
		files?: RawFile[],
	): Promise<void> {
		this.answered = true;
		if (!this.initial) {
			await this.sendInitial(value, files, false);
			return;
		}
		await this.sendAfterInitial(value, files);
	}

	private async sendInitial(
		value: InteractionResponse,
		files: RawFile[] | undefined,
		auto: boolean,
	): Promise<void> {
		value = responseWithNoPingsDefault(value);
		let refused: Error | undefined;
		const initial: InitialResponse = {
			type: value.type,
			ephemeral: isEphemeralResponse(value),
			auto,
			done: (async () => {
				try {
					await this.rest.call(
						"POST /interactions/:interaction/:token/callback",
						{
							params: {
								interaction: this.rawInteraction.id,
								token: this.rawInteraction.token,
							},
							body: value,
							files,
						},
					);
					return true;
				} catch (e) {
					if (
						discordErrorCode(e) ===
						d.RESTJSONErrorCodes
							.InteractionHasAlreadyBeenAcknowledged
					)
						return true; // someone (a REST retry) already did
					reportBackgroundFailure(e, "interaction sendraw");
					// Discord refused the body (Invalid Form Body): the interaction is still
					// unanswered, so the handler's error path can answer it
					if (
						discordErrorCode(e) ===
						d.RESTJSONErrorCodes.InvalidFormBodyOrContentType
					)
						refused = e instanceof Error ? e : new Error(String(e));
					return false;
				}
			})(),
			originalFilled: false,
		};
		this.initial = initial;
		const ok = await initial.done;
		if (!ok && refused !== undefined) {
			this.initial = null;
			this.answered = false;
			throw refused;
		}
	}

	/** Anything after the initial response: followups and edits. */
	private async sendAfterInitial(
		value: InteractionResponse,
		files: RawFile[] | undefined,
	): Promise<void> {
		const initial = this.initial!;
		if (!(await initial.done))
			throw new Error(
				"This interaction's initial response failed; can't respond to it any more.",
			);
		const webhook = {
			app: this.rawInteraction.application_id,
			token: this.rawInteraction.token,
		};
		const original = { ...webhook, message: "@original" };
		switch (value.type) {
			case d.InteractionResponseType.DeferredChannelMessageWithSource:
			case d.InteractionResponseType.DeferredMessageUpdate:
				return; // already answered
			case d.InteractionResponseType.UpdateMessage: {
				if (
					initial.type ===
					d.InteractionResponseType.DeferredChannelMessageWithSource
				)
					initial.originalFilled = true;
				await this.rest.call(
					"PATCH /webhooks/:app/:token/messages/:message",
					{
						params: original,
						body: withNoPingsDefault(value.data ?? {}),
						files,
					},
				);
				return;
			}
			case d.InteractionResponseType.ChannelMessageWithSource: {
				const data = withNoPingsDefault(value.data ?? {});
				if (
					initial.type ===
						d.InteractionResponseType
							.DeferredChannelMessageWithSource &&
					!initial.originalFilled
				) {
					initial.originalFilled = true;
					if (isEphemeralResponse(value) === initial.ephemeral) {
						// the "thinking…" message becomes the reply; its edit takes only
						// IS_COMPONENTS_V2 of the flags (a layout reply sets it here)
						const rest: { flags?: number } = { ...data };
						if ((rest.flags ?? 0) & d.MessageFlags.IsComponentsV2)
							rest.flags = d.MessageFlags.IsComponentsV2;
						else delete rest.flags;
						await this.rest.call(
							"PATCH /webhooks/:app/:token/messages/:message",
							{ params: original, body: rest, files },
						);
						return;
					}
					// visibility can't change after deferring: replace it
					await this.rest.call(
						"DELETE /webhooks/:app/:token/messages/:message",
						{ params: original },
					);
				}
				await this.rest.call("POST /webhooks/:app/:token", {
					params: webhook,
					body: data,
					files,
				});
				return;
			}
			case d.InteractionResponseType.Modal:
				if (initial.auto) {
					// Too slow to open the modal in time; it has to be the first response.
					await this.rest.call("POST /webhooks/:app/:token", {
						params: webhook,
						body: {
							content: interactionErrorText(
								raw("That took too long. Please try again."),
							).markdown,
							flags: d.MessageFlags.Ephemeral,
							allowed_mentions: { parse: [] },
						},
					});
					return;
				}
				throw new Error(
					"A modal must be the first response to an interaction.",
				);
			default:
				throw new Error(
					"Can't send response type " +
						value.type +
						" after the initial response.",
				);
		}
	}

	/**
	 * The safeguard: if nothing has answered by ~2 s, defer, so a slow handler
	 * (database, outside HTTP, big permission checks) still gets its reply in.
	 * Timed by the wall clock because Discord's limit is.
	 */
	startAutoDefer(): void {
		const received = Date.now();
		const deadline = Math.min(
			received + AUTO_DEFER_AFTER_RECEIVED_MS,
			snowflakeTime(this.rawInteraction.id) + AUTO_DEFER_AFTER_CREATED_MS,
		);
		const tick = () => {
			this.autoDeferTimer = undefined;
			if (this.initial) return;
			const left = deadline - Date.now();
			// short steps: under 1 s, so test harness timer scaling leaves them alone
			if (left > 0) {
				this.autoDeferTimer = setTimeout(tick, Math.min(left, 500));
				return;
			}
			const i = this.rawInteraction;
			const updatesMessage =
				i.type === d.InteractionType.MessageComponent ||
				(i.type === d.InteractionType.ModalSubmit && i.message != null);
			this.sendInitial(
				{
					type: updatesMessage
						? d.InteractionResponseType.DeferredMessageUpdate
						: d.InteractionResponseType
								.DeferredChannelMessageWithSource,
				},
				undefined,
				true,
			).catch((e: unknown) => log.error("auto-defer failed", { err: e }));
		};
		tick();
	}

	/** The handler is done: stop the safeguard, and remove a "thinking…" message nobody filled in. */
	async finish(): Promise<void> {
		if (this.autoDeferTimer) clearTimeout(this.autoDeferTimer);
		this.autoDeferTimer = undefined;
		const initial = this.initial;
		if (!initial || !initial.auto || this.answered) return;
		if (
			initial.type !==
				d.InteractionResponseType.DeferredChannelMessageWithSource ||
			initial.originalFilled
		)
			return;
		if (!(await initial.done)) return;
		initial.originalFilled = true;
		await this.delete();
	}

	async delete(): Promise<void> {
		const initial = this.initial;
		if (!initial)
			throw new Error("delete before responding to the interaction");
		if (!(await initial.done)) return;
		if (
			initial.type ===
			d.InteractionResponseType.DeferredChannelMessageWithSource
		)
			initial.originalFilled = true;
		await this.rest.call("DELETE /webhooks/:app/:token/messages/:message", {
			params: {
				app: this.rawInteraction.application_id,
				token: this.rawInteraction.token,
				message: "@original",
			},
		});
	}
	/** An ephemeral reply that pings no one. */
	async replyHiddenHideCommand(message: string): Promise<void> {
		await this.sendRaw({
			type: d.InteractionResponseType.ChannelMessageWithSource,
			data: {
				content: message,
				flags: d.MessageFlags.Ephemeral,
				allowed_mentions: { parse: [] },
			},
		});
	}
}
