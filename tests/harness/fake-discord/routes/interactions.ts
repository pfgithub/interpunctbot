// Interaction responses and the webhook routes of their followups and @original (no bot token on these routes).

import type { FakeDiscord } from "../../fake-discord";
import { snowflake } from "../world.ts";
import {
	DiscordError,
	LOADING,
	type FakeRoute,
	type InteractionReply,
} from "../protocol.ts";
import { checkChoices, checkMessageBody, checkModal } from "../checks.ts";

export function interactionRoutes(fake: FakeDiscord): void {
	// interactions (no bot token on these routes)
	const recordResponse = (id: string, r: InteractionReply) => {
		const list = fake.interactionResponses.get(id);
		if (!list) throw new DiscordError(404, 10062, "Unknown interaction");
		list.push(r);
	};
	const tokenToId = (token: string) => token.replace(/^itoken-/, "");
	/** Record a response real Discord would reject, then reject it the same way. */
	const reject = (
		route: FakeRoute,
		id: string,
		status: number,
		code: number,
		message: string,
	): never => {
		fake.interactionErrors.push({
			route,
			interaction: id,
			code,
			message,
		});
		throw new DiscordError(status, code, message);
	};
	/** Followups and @original need the initial response first (Discord: 10015 Unknown Webhook). */
	const requireAcked = (route: FakeRoute, id: string) => {
		const list = fake.interactionResponses.get(id);
		if (!list) reject(route, id, 404, 10062, "Unknown interaction");
		if (!list!.some((r) => r.kind === "callback"))
			reject(route, id, 404, 10015, "Unknown Webhook");
	};
	fake.route(
		"POST /interactions/:interaction/:token/callback",
		({ params, body, query }) => {
			const route = "POST /interactions/:interaction/:token/callback";
			const list = fake.interactionResponses.get(params.interaction);
			if (!list)
				throw new DiscordError(404, 10062, "Unknown interaction");
			if (list.some((r) => r.kind === "callback"))
				reject(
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
					route,
					params.interaction,
					404,
					10062,
					"Unknown interaction",
				);
			// type 7 (UPDATE_MESSAGE) edits the message the component is on
			const source = fake.interactionMessages.get(params.interaction);
			if (body?.type === 4) checkMessageBody(body.data);
			if (body?.type === 8) checkChoices(body.data);
			if (body?.type === 9) checkModal(body.data);
			if (body?.type === 7 && source)
				checkMessageBody(body.data ?? {}, source);
			recordResponse(params.interaction, {
				kind: "callback",
				...body,
			});
			if (body?.type === 7 && source)
				fake.applyEdit(source, body.data ?? {});
			if (
				fake.storeInteractionReplies &&
				(body?.type === 4 || body?.type === 5)
			) {
				const reply = fake.storeReply(
					params.interaction,
					body.data,
					body.type === 5,
				);
				if (reply) fake.replyMessages.set(params.interaction, reply);
			}
			// with_response: the interaction and, for a reply or an update, its message
			if (query.with_response === "true") {
				const reply = fake.replyMessages.get(params.interaction);
				const message =
					body?.type === 7 && source
						? fake.messageToApi(source)
						: body?.type === 4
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
	fake.routeOutsideTable(
		"PATCH /webhooks/:app/:token/messages/@original",
		({ params, body }) => {
			const id = tokenToId(params.token);
			requireAcked("PATCH /webhooks/:app/:token/messages/@original", id);
			// after a type 6/7 callback, "@original" is the message the component is on
			const source = fake.interactionMessages.get(id);
			const cb = fake.interactionResponses
				.get(id)
				?.find((r) => r.kind === "callback");
			const onSource = source && (cb?.type === 6 || cb?.type === 7);
			// otherwise it's the deferred reply ("thinking…"), a message without content
			checkMessageBody(body ?? {}, onSource ? source : undefined);
			recordResponse(id, { kind: "edit_original", data: body });
			if (source && (cb?.type === 6 || cb?.type === 7)) {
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
				"DELETE /webhooks/:app/:token/messages/@original",
				tokenToId(params.token),
			);
			recordResponse(tokenToId(params.token), {
				kind: "delete_original",
			});
			const reply = fake.replyMessages.get(tokenToId(params.token));
			if (reply) fake.deleteStored(reply);
			return { status: 204 };
		},
	);
	fake.route("POST /webhooks/:app/:token", ({ params, body, query }) => {
		requireAcked("POST /webhooks/:app/:token", tokenToId(params.token));
		checkMessageBody(body);
		const id = tokenToId(params.token);
		recordResponse(id, {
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
	// demo: a followup (storeInteractionReplies) edited or deleted
	const followupOr404 = (token: string, messageId: string) => {
		const m = fake.messages.get(messageId);
		const meta = m?.interaction_metadata as { id?: string } | undefined;
		if (!m || m.deleted || meta?.id !== tokenToId(token))
			throw new DiscordError(404, 10008, "Unknown Message");
		return m;
	};
	fake.route(
		"PATCH /webhooks/:app/:token/messages/:message",
		({ params, body }) => {
			const m = followupOr404(params.token, params.message);
			return { status: 200, body: fake.applyEdit(m, body ?? {}) };
		},
	);
	fake.route(
		"DELETE /webhooks/:app/:token/messages/:message",
		({ params }) => {
			fake.deleteStored(followupOr404(params.token, params.message));
			return { status: 204 };
		},
	);
}
