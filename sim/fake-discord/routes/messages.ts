// Messages in a channel: send, fetch, edit, delete, crosspost, bulk delete, typing and reactions.

import { ChannelType, RESTJSONErrorCodes as Code } from "discord-api-types/v10";
import type { FakeDiscord } from "../../fake-discord.ts";
import { Perm as P, type FakeChannel } from "../world.ts";
import { DiscordError } from "../protocol.ts";
import { checkMessageBody } from "../checks.ts";

export function messageRoutes(fake: FakeDiscord): void {
	sendAndEditRoutes(fake);
	listRoutes(fake);
	reactionRoutes(fake);
}

/**
 * The message a new message replies to, checked as Discord does: replying needs Read Message
 * History; a reply to a message that's gone fails, unless `fail_if_not_exists` is false,
 * which sends it as a plain message (undefined).
 */
function replyTarget(
	fake: FakeDiscord,
	channel: FakeChannel,
	ref: { message_id?: string; fail_if_not_exists?: boolean } | undefined,
): string | undefined {
	if (!ref?.message_id) return undefined;
	if (channel.guild_id) {
		const perms = fake.guilds
			.get(channel.guild_id)!
			.permissionsFor(fake.botUser.id, channel);
		if (!(perms & P.ReadMessageHistory))
			throw new DiscordError(
				400,
				Code.CannotReplyWithoutPermissionToReadMessageHistory,
				"Cannot reply without permission to read message history",
			);
	}
	try {
		fake.messageOr404(channel.id, ref.message_id);
	} catch {
		if (ref.fail_if_not_exists === false) return undefined;
		throw new DiscordError(
			400,
			Code.InvalidFormBodyOrContentType,
			"Invalid Form Body (message_reference: Unknown message)",
		);
	}
	return ref.message_id;
}

/** Sending, fetching, editing and deleting messages, and typing. */
function sendAndEditRoutes(fake: FakeDiscord): void {
	fake.route("POST /channels/:channel/messages", ({ params, body }) => {
		const channel = fake.channelOr404(params.channel);
		fake.requirePerm(channel, P.ViewChannel | P.SendMessages);
		checkMessageBody(body);
		const repliesTo = replyTarget(fake, channel, body?.message_reference);
		const attachments = fake.uploads(channel.id, body?._files ?? []);
		const msg = fake.createMessage(
			channel,
			fake.botUser,
			body?.content ?? "",
			{
				embeds: body?.embeds ?? [],
				components: body?.components ?? [],
				attachments,
				// the flags a message is created with that it keeps (IS_COMPONENTS_V2,
				// SUPPRESS_NOTIFICATIONS, SUPPRESS_EMBEDS)
				flags: (body?.flags ?? 0) & ((1 << 15) | (1 << 12) | (1 << 2)),
				...(body?.poll ? { poll: body.poll } : {}),
				// a reply: Discord's type 19 (REPLY), with the reference
				...(repliesTo
					? {
							type: 19,
							message_reference: {
								message_id: repliesTo,
								channel_id: channel.id,
								...(channel.guild_id
									? { guild_id: channel.guild_id }
									: {}),
							},
						}
					: {}),
			},
		);
		if (body?.allowed_mentions)
			fake.allowedMentions.set(msg.id, body.allowed_mentions);
		const api = fake.messageToApi(msg);
		// Discord echoes the bot's own messages back over the gateway.
		fake.dispatchSoon("MESSAGE_CREATE", {
			...api,
			channel_type: channel.type,
		});
		return { status: 200, body: api };
	});
	fake.route("GET /channels/:channel/messages/:message", ({ params }) => {
		const channel = fake.channelOr404(params.channel);
		fake.requirePerm(channel, P.ViewChannel | P.ReadMessageHistory);
		return {
			status: 200,
			body: fake.messageToApi(
				fake.messageOr404(channel.id, params.message),
				false,
			),
		};
	});
	fake.route(
		"PATCH /channels/:channel/messages/:message",
		({ params, body }) => {
			const channel = fake.channelOr404(params.channel);
			const msg = fake.messageOr404(channel.id, params.message);
			if (msg.author.id !== fake.botUser.id)
				throw new DiscordError(
					403,
					50005,
					"Cannot edit a message authored by another user",
				);
			return { status: 200, body: fake.applyEdit(msg, body ?? {}) };
		},
	);
	fake.route("DELETE /channels/:channel/messages/:message", ({ params }) => {
		const channel = fake.channelOr404(params.channel);
		const msg = fake.messageOr404(channel.id, params.message);
		if (msg.author.id !== fake.botUser.id)
			fake.requirePerm(channel, P.ManageMessages);
		msg.deleted = true;
		fake.dispatchSoon("MESSAGE_DELETE", {
			id: msg.id,
			channel_id: channel.id,
			guild_id: channel.guild_id,
		});
		return { status: 204 };
	});
	fake.route(
		"POST /channels/:channel/messages/:message/crosspost",
		({ params }) => {
			const channel = fake.channelOr404(params.channel);
			const msg = fake.messageOr404(channel.id, params.message);
			if (channel.type !== ChannelType.GuildAnnouncement)
				throw new DiscordError(
					400,
					50024,
					"Cannot execute action on this channel type",
				);
			if (msg.flags & 1)
				throw new DiscordError(
					400,
					40033,
					"This message has already been crossposted.",
				);
			msg.flags |= 1;
			return { status: 200, body: fake.messageToApi(msg) };
		},
	);
	fake.route("POST /channels/:channel/typing", ({ params }) => {
		fake.channelOr404(params.channel);
		return { status: 204 };
	});
}

/** A channel's messages, newest first, and deleting several at once. */
function listRoutes(fake: FakeDiscord): void {
	fake.route("GET /channels/:channel/messages", ({ params, query }) => {
		const channel = fake.channelOr404(params.channel);
		fake.requirePerm(channel, P.ViewChannel | P.ReadMessageHistory);
		let list = [...fake.messages.values()]
			.filter(
				(m) =>
					m.channel_id === channel.id &&
					!m.deleted &&
					!fake.ephemeralFor.has(m.id),
			)
			.sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1)); // newest first
		const { before, after } = query;
		if (before) list = list.filter((m) => BigInt(m.id) < BigInt(before));
		if (after) list = list.filter((m) => BigInt(m.id) > BigInt(after));
		const limit = Math.min(Number(query.limit ?? 50), 100);
		return {
			status: 200,
			body: list.slice(0, limit).map((m) => fake.messageToApi(m, false)),
		};
	});
	fake.route(
		"POST /channels/:channel/messages/bulk-delete",
		({ params, body }) => {
			const channel = fake.channelOr404(params.channel);
			fake.requirePerm(channel, P.ManageMessages);
			const ids: string[] = body?.messages ?? [];
			if (ids.length < 2 || ids.length > 100)
				throw new DiscordError(
					400,
					50016,
					"You must provide between 2 and 100 messages",
				);
			for (const id of ids) {
				const m = fake.messages.get(id);
				if (m && m.channel_id === channel.id) m.deleted = true;
			}
			fake.dispatchSoon("MESSAGE_DELETE_BULK", {
				ids,
				channel_id: channel.id,
				guild_id: channel.guild_id,
			});
			return { status: 204 };
		},
	);
}

/** The bot's reactions, removing a member's, and who reacted (matched in this order: @me first). */
function reactionRoutes(fake: FakeDiscord): void {
	fake.route(
		"PUT /channels/:channel/messages/:message/reactions/:emoji/@me",
		({ params }) => {
			const channel = fake.channelOr404(params.channel);
			fake.requirePerm(
				channel,
				P.ViewChannel | P.ReadMessageHistory | P.AddReactions,
			);
			const msg = fake.messageOr404(channel.id, params.message);
			let r = msg.reactions.find((x) => x.emoji === params.emoji);
			if (!r)
				msg.reactions.push((r = { emoji: params.emoji, user_ids: [] }));
			if (!r.user_ids.includes(fake.botUser.id))
				r.user_ids.push(fake.botUser.id);
			return { status: 204 };
		},
	);
	fake.route(
		"DELETE /channels/:channel/messages/:message/reactions/:emoji/@me",
		({ params }) => {
			const channel = fake.channelOr404(params.channel);
			const msg = fake.messageOr404(channel.id, params.message);
			const r = msg.reactions.find((x) => x.emoji === params.emoji);
			if (r) r.user_ids = r.user_ids.filter((u) => u !== fake.botUser.id);
			return { status: 204 };
		},
	);
	// remove one user's reaction
	fake.route(
		"DELETE /channels/:channel/messages/:message/reactions/:emoji/:user",
		({ params }) => {
			const channel = fake.channelOr404(params.channel);
			fake.requirePerm(channel, P.ManageMessages);
			const msg = fake.messageOr404(channel.id, params.message);
			const r = msg.reactions.find((x) => x.emoji === params.emoji);
			if (r) r.user_ids = r.user_ids.filter((u) => u !== params.user);
			return { status: 204 };
		},
	);
	// tickets: users who reacted with an emoji (newest-first order not modelled)
	fake.route(
		"GET /channels/:channel/messages/:message/reactions/:emoji",
		({ params, query }) => {
			const channel = fake.channelOr404(params.channel);
			fake.requirePerm(channel, P.ViewChannel | P.ReadMessageHistory);
			const msg = fake.messageOr404(channel.id, params.message);
			const r = msg.reactions.find((x) => x.emoji === params.emoji);
			if (!r) throw new DiscordError(404, 10014, "Unknown Emoji");
			const limit = Math.min(Number(query.limit ?? 25), 100);
			const users = r.user_ids
				.map((id) =>
					id === fake.botUser.id
						? fake.botUser
						: [...fake.guilds.values()]
								.map((g) => g.members.get(id)?.user)
								.find(Boolean),
				)
				.filter(Boolean);
			return { status: 200, body: users.slice(0, limit) };
		},
	);
}
