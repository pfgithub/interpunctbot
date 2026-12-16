// Interaction responses and the webhook routes of their followups and @original (no bot token on these routes).

import { InteractionResponseType } from "discord-api-types/v10";
import type { FakeDiscord } from "../../fake-discord.ts";
import { snowflake } from "../world.ts";
import {
	DiscordError,
	LOADING,
	type FakeRoute,
	type InteractionReply,
} from "../protocol.ts";
import { checkChoices, checkMessageBody, checkModal } from "../checks.ts";

export function interactionRoutes(fake: FakeDiscord): void {
	callbackRoute(fake);
	originalRoutes(fake);
	followupRoutes(fake);
}

/** Records a response to the interaction; an unknown one is Discord's 10062. */
function recordResponse(
	fake: FakeDiscord,
	id: string,
	r: InteractionReply,
): void {
	const list = fake.interactionResponses.get(id);
	if (!list) throw new DiscordError(404, 10062, "Unknown interaction");
	list.push(r);
}

const tokenToId = (token: string) => token.replace(/^itoken-/, "");

/** Record a response real Discord would reject, then reject it the same way. */
function reject(
	fake: FakeDiscord,
	route: FakeRoute,
	id: string,
	status: number,
	code: number,
	message: string,
): never {
	fake.interactionErrors.push({ route, interaction: id, code, message });
	throw new DiscordError(status, code, message);
}

/** Followups and @original need the initial response first (Discord: 10015 Unknown Webhook). */
function requireAcked(fake: FakeDiscord, route: FakeRoute, id: string): void {
	const list = fake.interactionResponses.get(id);
	if (!list) reject(fake, route, id, 404, 10062, "Unknown interaction");
	if (!list.some((r) => r.kind === "callback"))
		reject(fake, route, id, 404, 10015, "Unknown Webhook");
}

/** A followup the demo stores (storeInteractionReplies), by its interaction's token. */
function followupOr404(fake: FakeDiscord, token: string, messageId: string) {
	const m = fake.messages.get(messageId);
	const meta = m?.interaction_metadata as { id?: string } | undefined;
	if (!m || m.deleted || meta?.id !== tokenToId(token))
		throw new DiscordError(404, 10008, "Unknown Message");
	return m;
}

/** The interaction's first response (POST …/callback). */
function callbackRoute(fake: FakeDiscord): void {
	fake.route(
		"POST /interactions/:interaction/:token/callback",
		({ params, body, query }) => {
			const route = "POST /interactions/:interaction/:token/callback";
			const list = fake.interactionResponses.get(params.interaction);
			if (!list)
				throw new DiscordError(404, 10062, "Unknown interaction");
			if (list.some((r) => r.kind === "callback"))
				reject(
					fake,
					route,
					params.interaction,
					400,
					40060,
					"Interaction has already been acknowledged.",
				);
			const created =
				fake.interactionCreatedAt.get(params.interaction) ?? Date.now();
			if (Date.now() - created > fake.interactionDeadlineMs)
				reject(
					fake,
					route,
					params.interaction,
					404,
					10062,
					"Unknown interaction",
				);
			// UpdateMessage edits the message the component is on
			const source = fake.interactionMessages.get(params.interaction);
			if (body?.type === InteractionResponseType.ChannelMessageWithSource)
				checkMessageBody(body.data);
			if (
				body?.type ===
				InteractionResponseType.ApplicationCommandAutocompleteResult
			)
				checkChoices(body.data);
			if (body?.type === InteractionResponseType.Modal)
				checkModal(body.data);
			if (body?.type === InteractionResponseType.UpdateMessage && source)
				checkMessageBody(body.data ?? {}, source);
			recordResponse(fake, params.interaction, {
				kind: "callback",
				...body,
			});
			if (body?.type === InteractionResponseType.UpdateMessage && source)
				fake.applyEdit(source, body.data ?? {});
			if (
				fake.storeInteractionReplies &&
				(body?.type ===
					InteractionResponseType.ChannelMessageWithSource ||
					body?.type ===
						InteractionResponseType.DeferredChannelMessageWithSource)
			) {
				const reply = fake.storeReply(params.interaction, body.data, {
					loading:
						body.type ===
						InteractionResponseType.DeferredChannelMessageWithSource,
				});
				if (reply) fake.replyMessages.set(params.interaction, reply);
			}
			// with_response: the interaction and, for a reply or an update, its message
			if (query.with_response === "true") {
				const reply = fake.replyMessages.get(params.interaction);
				const message =
					body?.type === InteractionResponseType.UpdateMessage &&
					source
						? fake.messageToApi(source)
						: body?.type ===
							  InteractionResponseType.ChannelMessageWithSource
							? reply
								? fake.messageToApi(reply)
								: fake.withScan({
										id: snowflake(),
										channel_id: fake.interactionChannelId(
											params.interaction,
										),
										...body.data,
									})
							: undefined;
				return {
					status: 200,
					body: {
						interaction: { id: params.interaction, type: 2 },
						resource: {
							type: body?.type,
							...(message ? { message } : {}),
						},
					},
				};
			}
			return { status: 204 };
		},
	);
}

/** Editing and deleting the original response (@original, matched before …/:message). */
function originalRoutes(fake: FakeDiscord): void {
	fake.routeOutsideTable(
		"PATCH /webhooks/:app/:token/messages/@original",
		({ params, body }) => {
			const id = tokenToId(params.token);
			requireAcked(
				fake,
				"PATCH /webhooks/:app/:token/messages/@original",
				id,
			);
			// after a type 6/7 callback, "@original" is the message the component is on
			const source = fake.interactionMessages.get(id);
			const cb = fake.interactionResponses
				.get(id)
				?.find((r) => r.kind === "callback");
			const onSource =
				source &&
				(cb?.type === InteractionResponseType.DeferredMessageUpdate ||
					cb?.type === InteractionResponseType.UpdateMessage);
			// otherwise it's the deferred reply ("thinking…"), a message without content
			checkMessageBody(body ?? {}, onSource ? source : undefined);
			recordResponse(fake, id, { kind: "edit_original", data: body });
			if (
				source &&
				(cb?.type === InteractionResponseType.DeferredMessageUpdate ||
					cb?.type === InteractionResponseType.UpdateMessage)
			) {
				return {
					status: 200,
					body: fake.applyEdit(source, body ?? {}),
				};
			}
			const reply = fake.replyMessages.get(id);
			if (reply)
				return {
					status: 200,
					body: fake.applyEdit(reply, body ?? {}),
				};
			return {
				status: 200,
				body: fake.withScan({
					id: snowflake(),
					channel_id: fake.interactionChannelId(id),
					...body,
				}),
			};
		},
	);
	fake.routeOutsideTable(
		"DELETE /webhooks/:app/:token/messages/@original",
		({ params }) => {
			requireAcked(
				fake,
				"DELETE /webhooks/:app/:token/messages/@original",
				tokenToId(params.token),
			);
			recordResponse(fake, tokenToId(params.token), {
				kind: "delete_original",
			});
			const reply = fake.replyMessages.get(tokenToId(params.token));
			if (reply) fake.deleteStored(reply);
			return { status: 204 };
		},
	);
}

/** Followups: sending one, and the demo's editing or deleting one. */
function followupRoutes(fake: FakeDiscord): void {
	fake.route("POST /webhooks/:app/:token", ({ params, body, query }) => {
		requireAcked(
			fake,
			"POST /webhooks/:app/:token",
			tokenToId(params.token),
		);
		checkMessageBody(body);
		const id = tokenToId(params.token);
		recordResponse(fake, id, {
			kind: "followup",
			data: body,
		});
		if (fake.storeInteractionReplies) {
			// the first followup after a defer fills in the "thinking…" message
			const reply = fake.replyMessages.get(id);
			if (reply && reply.flags & LOADING && !reply.deleted) {
				const filled = fake.applyEdit(reply, body ?? {});
				return query.wait === "true"
					? { status: 200, body: filled }
					: { status: 204 };
			}
			const msg = fake.storeReply(id, body);
			if (msg && query.wait === "true")
				return { status: 200, body: fake.messageToApi(msg) };
		}
		// like Discord: the message only with ?wait=true, else 204
		if (query.wait !== "true") return { status: 204 };
		return {
			status: 200,
			body: fake.withScan({
				id: snowflake(),
				channel_id: fake.interactionChannelId(id),
				...body,
			}),
		};
	});
	fake.route(
		"PATCH /webhooks/:app/:token/messages/:message",
		({ params, body }) => {
			const m = followupOr404(fake, params.token, params.message);
			return { status: 200, body: fake.applyEdit(m, body ?? {}) };
		},
	);
	fake.route(
		"DELETE /webhooks/:app/:token/messages/:message",
		({ params }) => {
			fake.deleteStored(
				followupOr404(fake, params.token, params.message),
			);
			return { status: 204 };
		},
	);
}
