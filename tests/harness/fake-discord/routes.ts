// The REST routes the fake Discord answers, as Discord does (errors included). Add one as
// the bot turns out to need it, with realistic behaviour.

import type { FakeDiscord } from "../fake-discord";
import {
	channelToApi,
	emojiToApi,
	memberToApi,
	Perm as P,
	pickChannelExtras,
	snowflake,
	type FakeChannel,
} from "./world.ts";
import { DiscordError, LOADING, type RouteParams } from "./protocol.ts";
import { checkChoices, checkMessageBody, checkModal } from "./checks.ts";

export function installRoutes(fake: FakeDiscord): void {
	fake.route("GET", "/gateway/bot", () => ({
		status: 200,
		body: {
			url: fake.baseUrl.replace("http", "ws") + "/gateway",
			shards: fake.recommendedShards,
			session_start_limit: {
				total: 1000,
				remaining: 1000,
				reset_after: 0,
				max_concurrency: 1,
			},
		},
	}));
	fake.route("GET", "/users/@me", () => ({
		status: 200,
		body: fake.botUser,
	}));

	// application commands (global). Stored so a second boot sees them.
	const commands = fake.registeredCommands;
	fake.route("GET", "/applications/:app/commands", () => ({
		status: 200,
		body: [...commands.values()],
	}));
	fake.route("POST", "/applications/:app/commands", ({ body }) => {
		const existing = [...commands.values()].find(
			(c) => c.name === body.name,
		);
		const cmd = {
			...body,
			id: existing?.id ?? snowflake(),
			application_id: fake.applicationId,
			version: snowflake(),
		};
		commands.set(cmd.id, cmd);
		return { status: existing ? 200 : 201, body: cmd };
	});
	fake.route("DELETE", "/applications/:app/commands/:id", ({ params }) => {
		commands.delete(params.id);
		return { status: 204 };
	});

	// messages
	fake.route("POST", "/channels/:channel_id/messages", ({ params, body }) => {
		const channel = fake.channelOr404(params.channel_id);
		fake.requirePerm(channel, P.ViewChannel | P.SendMessages);
		checkMessageBody(body);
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
				...(body?.message_reference
					? {
							type: 19,
							message_reference: {
								message_id: body.message_reference.message_id,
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
	fake.route(
		"GET",
		"/channels/:channel_id/messages/:message_id",
		({ params }) => {
			const channel = fake.channelOr404(params.channel_id);
			fake.requirePerm(channel, P.ViewChannel | P.ReadMessageHistory);
			return {
				status: 200,
				body: fake.messageToApi(
					fake.messageOr404(channel.id, params.message_id),
					false,
				),
			};
		},
	);
	fake.route(
		"PATCH",
		"/channels/:channel_id/messages/:message_id",
		({ params, body }) => {
			const channel = fake.channelOr404(params.channel_id);
			const msg = fake.messageOr404(channel.id, params.message_id);
			if (msg.author.id !== fake.botUser.id)
				throw new DiscordError(
					403,
					50005,
					"Cannot edit a message authored by another user",
				);
			return { status: 200, body: fake.applyEdit(msg, body ?? {}) };
		},
	);
	fake.route(
		"DELETE",
		"/channels/:channel_id/messages/:message_id",
		({ params }) => {
			const channel = fake.channelOr404(params.channel_id);
			const msg = fake.messageOr404(channel.id, params.message_id);
			if (msg.author.id !== fake.botUser.id)
				fake.requirePerm(channel, P.ManageMessages);
			msg.deleted = true;
			fake.dispatchSoon("MESSAGE_DELETE", {
				id: msg.id,
				channel_id: channel.id,
				guild_id: channel.guild_id,
			});
			return { status: 204 };
		},
	);
	fake.route(
		"POST",
		"/channels/:channel_id/messages/:message_id/crosspost",
		({ params }) => {
			const channel = fake.channelOr404(params.channel_id);
			const msg = fake.messageOr404(channel.id, params.message_id);
			if (channel.type !== 5)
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
	fake.route(
		"PUT",
		"/channels/:channel_id/messages/:message_id/reactions/:emoji/@me",
		({ params }) => {
			const channel = fake.channelOr404(params.channel_id);
			fake.requirePerm(
				channel,
				P.ViewChannel | P.ReadMessageHistory | P.AddReactions,
			);
			const msg = fake.messageOr404(channel.id, params.message_id);
			let r = msg.reactions.find((x) => x.emoji === params.emoji);
			if (!r)
				msg.reactions.push((r = { emoji: params.emoji, user_ids: [] }));
			if (!r.user_ids.includes(fake.botUser.id))
				r.user_ids.push(fake.botUser.id);
			return { status: 204 };
		},
	);
	fake.route("POST", "/channels/:channel_id/typing", ({ params }) => {
		fake.channelOr404(params.channel_id);
		return { status: 204 };
	});

	fake.route(
		"DELETE",
		"/channels/:channel_id/messages/:message_id/reactions/:emoji/@me",
		({ params }) => {
			const channel = fake.channelOr404(params.channel_id);
			const msg = fake.messageOr404(channel.id, params.message_id);
			const r = msg.reactions.find((x) => x.emoji === params.emoji);
			if (r) r.user_ids = r.user_ids.filter((u) => u !== fake.botUser.id);
			return { status: 204 };
		},
	);
	// remove every reaction with this emoji
	fake.route(
		"DELETE",
		"/channels/:channel_id/messages/:message_id/reactions/:emoji",
		({ params }) => {
			const channel = fake.channelOr404(params.channel_id);
			fake.requirePerm(channel, P.ManageMessages);
			const msg = fake.messageOr404(channel.id, params.message_id);
			msg.reactions = msg.reactions.filter(
				(x) => x.emoji !== params.emoji,
			);
			return { status: 204 };
		},
	);
	fake.route(
		"DELETE",
		"/channels/:channel_id/messages/:message_id/reactions/:emoji/:user_id",
		({ params }) => {
			const channel = fake.channelOr404(params.channel_id);
			fake.requirePerm(channel, P.ManageMessages);
			const msg = fake.messageOr404(channel.id, params.message_id);
			const r = msg.reactions.find((x) => x.emoji === params.emoji);
			if (r) r.user_ids = r.user_ids.filter((u) => u !== params.user_id);
			return { status: 204 };
		},
	);
	fake.route("GET", "/channels/:channel_id/messages", ({ params, query }) => {
		const channel = fake.channelOr404(params.channel_id);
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
		"POST",
		"/channels/:channel_id/messages/bulk-delete",
		({ params, body }) => {
			const channel = fake.channelOr404(params.channel_id);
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
	fake.route("GET", "/channels/:channel_id/pins", ({ params }) => {
		const channel = fake.channelOr404(params.channel_id);
		const pins = [...fake.messages.values()].filter(
			(m) => m.channel_id === channel.id && m.pinned && !m.deleted,
		);
		return {
			status: 200,
			body: pins.map((m) => fake.messageToApi(m, false)),
		};
	});
	fake.route(
		"PUT",
		"/channels/:channel_id/pins/:message_id",
		({ params }) => {
			const channel = fake.channelOr404(params.channel_id);
			fake.requirePerm(channel, P.ManageMessages);
			const msg = fake.messageOr404(channel.id, params.message_id);
			msg.pinned = true;
			return { status: 204 };
		},
	);
	fake.route(
		"DELETE",
		"/channels/:channel_id/pins/:message_id",
		({ params }) => {
			const channel = fake.channelOr404(params.channel_id);
			fake.requirePerm(channel, P.ManageMessages);
			const msg = fake.messageOr404(channel.id, params.message_id);
			msg.pinned = false;
			return { status: 204 };
		},
	);

	// channels
	fake.route("GET", "/channels/:channel_id", ({ params }) => {
		const channel = fake.channelOr404(params.channel_id);
		return { status: 200, body: channelToApi(channel) };
	});
	fake.route("PATCH", "/channels/:channel_id", ({ params, body }) => {
		const channel = fake.channelOr404(params.channel_id);
		fake.requirePerm(channel, P.ManageChannels);
		if (body.name !== undefined) channel.name = body.name;
		if (body.rate_limit_per_user !== undefined)
			(channel as any).rate_limit_per_user = body.rate_limit_per_user;
		if (body.topic !== undefined) (channel as any).topic = body.topic;
		if (body.parent_id !== undefined)
			(channel as any).parent_id = body.parent_id;
		if (body.permission_overwrites !== undefined) {
			channel.permission_overwrites = body.permission_overwrites.map(
				(o: any) => ({
					id: o.id,
					type: Number(o.type) as 0 | 1,
					allow: BigInt(o.allow ?? 0),
					deny: BigInt(o.deny ?? 0),
				}),
			);
		}
		const api = {
			...channelToApi(channel),
			...pickChannelExtras(channel),
		};
		fake.dispatchSoon("CHANNEL_UPDATE", api);
		return { status: 200, body: api };
	});
	fake.route("DELETE", "/channels/:channel_id", ({ params }) => {
		const channel = fake.channelOr404(params.channel_id);
		fake.requirePerm(channel, P.ManageChannels);
		fake.channels.delete(channel.id);
		const guild = fake.guilds.get(channel.guild_id);
		if (guild) guild.channels.splice(guild.channels.indexOf(channel), 1);
		const api = channelToApi(channel);
		fake.dispatchSoon("CHANNEL_DELETE", api);
		return { status: 200, body: api };
	});
	fake.route(
		"PUT",
		"/channels/:channel_id/permissions/:overwrite_id",
		({ params, body }) => {
			const channel = fake.channelOr404(params.channel_id);
			fake.requirePerm(channel, P.ManageRoles);
			channel.permission_overwrites =
				channel.permission_overwrites.filter(
					(o) => o.id !== params.overwrite_id,
				);
			channel.permission_overwrites.push({
				id: params.overwrite_id,
				type: Number(body.type) as 0 | 1,
				allow: BigInt(body.allow ?? 0),
				deny: BigInt(body.deny ?? 0),
			});
			fake.dispatchSoon("CHANNEL_UPDATE", channelToApi(channel));
			return { status: 204 };
		},
	);
	fake.route(
		"DELETE",
		"/channels/:channel_id/permissions/:overwrite_id",
		({ params }) => {
			const channel = fake.channelOr404(params.channel_id);
			fake.requirePerm(channel, P.ManageRoles);
			channel.permission_overwrites =
				channel.permission_overwrites.filter(
					(o) => o.id !== params.overwrite_id,
				);
			fake.dispatchSoon("CHANNEL_UPDATE", channelToApi(channel));
			return { status: 204 };
		},
	);
	fake.route("POST", "/guilds/:guild_id/channels", ({ params, body }) => {
		const guild = fake.guildOr404(params.guild_id);
		const botPerms = guild.permissionsFor(fake.botUser.id);
		if (!(botPerms & P.ManageChannels))
			throw new DiscordError(403, 50013, "Missing Permissions");
		// like Discord: overwrites may only allow or deny what the bot itself has
		if (!(botPerms & P.Administrator))
			for (const o of body.permission_overwrites ?? [])
				if ((BigInt(o.allow ?? 0) | BigInt(o.deny ?? 0)) & ~botPerms)
					throw new DiscordError(403, 50013, "Missing Permissions");
		if (
			body.parent_id &&
			guild.channels.filter(
				(c) => (c as any).parent_id === body.parent_id,
			).length >= 50
		)
			throw new DiscordError(400, 50035, "Invalid Form Body");
		const channel = guild.addChannel(body.name, {
			type: body.type ?? 0,
			overwrites: (body.permission_overwrites ?? []).map((o: any) => ({
				id: o.id,
				type: Number(o.type) as 0 | 1,
				allow: BigInt(o.allow ?? 0),
				deny: BigInt(o.deny ?? 0),
			})),
			parent_id: body.parent_id ?? undefined,
			topic: body.topic ?? undefined,
		});
		return {
			status: 201,
			body: {
				...channelToApi(channel),
				...pickChannelExtras(channel),
			},
		};
	});

	// DMs
	fake.route("POST", "/users/@me/channels", ({ body }) => {
		const user = [...fake.guilds.values()]
			.map((g) => g.members.get(body.recipient_id)?.user)
			.find(Boolean);
		if (!user) throw new DiscordError(404, 10013, "Unknown User");
		const ch = fake.dmChannelFor(user);
		return {
			status: 200,
			body: {
				id: ch.id,
				type: 1,
				last_message_id: ch.last_message_id,
				recipients: [user],
			},
		};
	});

	// a guild the bot isn't in: 403 Missing Access (10004 Unknown Guild once it's deleted)
	fake.route("GET", "/guilds/:guild_id", ({ params }) => {
		const guild = fake.guildOr404(params.guild_id);
		if (!guild.members.has(fake.botUser.id))
			throw new DiscordError(403, 50001, "Missing Access");
		const {
			members: _m,
			channels: _c,
			threads: _t,
			presences: _p,
			voice_states: _v,
			joined_at: _j,
			large: _l,
			member_count: _n,
			unavailable: _u,
			stage_instances: _s,
			guild_scheduled_events: _e,
			...api
		} = guild.toGatewayPayload() as Record<string, unknown>;
		return { status: 200, body: api };
	});

	// members & roles
	fake.route("GET", "/guilds/:guild_id/roles/member-counts", ({ params }) => {
		const guild = fake.guildOr404(params.guild_id);
		const counts: Record<string, number> = {};
		for (const r of guild.roles)
			if (r.id !== guild.id)
				counts[r.id] = [...guild.members.values()].filter((m) =>
					m.roles.includes(r.id),
				).length;
		return { status: 200, body: counts };
	});
	fake.route("GET", "/guilds/:guild_id/members/:user_id", ({ params }) => {
		const guild = fake.guildOr404(params.guild_id);
		const m = guild.members.get(params.user_id);
		if (!m) throw new DiscordError(404, 10007, "Unknown Member");
		return { status: 200, body: memberToApi(m) };
	});
	const roleChange =
		(add: boolean) =>
		({
			params,
		}: {
			params: RouteParams<"/guilds/:guild_id/members/:user_id/roles/:role_id">;
		}) => {
			const guild = fake.guildOr404(params.guild_id);
			const m = guild.members.get(params.user_id);
			if (!m) throw new DiscordError(404, 10007, "Unknown Member");
			const role = guild.roles.find((r) => r.id === params.role_id);
			if (!role) throw new DiscordError(404, 10011, "Unknown Role");
			if (!(guild.permissionsFor(fake.botUser.id) & P.ManageRoles))
				throw new DiscordError(403, 50013, "Missing Permissions");
			if (role.position >= guild.highestRolePosition(fake.botUser.id))
				throw new DiscordError(403, 50013, "Missing Permissions");
			m.roles = m.roles.filter((r) => r !== role.id);
			if (add) m.roles.push(role.id);
			fake.dispatchSoon("GUILD_MEMBER_UPDATE", {
				guild_id: guild.id,
				...memberToApi(m),
			});
			return { status: 204 };
		};
	fake.route(
		"PUT",
		"/guilds/:guild_id/members/:user_id/roles/:role_id",
		roleChange(true),
	);
	fake.route(
		"DELETE",
		"/guilds/:guild_id/members/:user_id/roles/:role_id",
		roleChange(false),
	);
	fake.route("PUT", "/guilds/:guild_id/bans/:user_id", ({ params }) => {
		const guild = fake.guildOr404(params.guild_id);
		if (!(guild.permissionsFor(fake.botUser.id) & P.BanMembers))
			throw new DiscordError(403, 50013, "Missing Permissions");
		const m = guild.members.get(params.user_id);
		if (m) {
			guild.members.delete(params.user_id);
			fake.dispatchSoon("GUILD_MEMBER_REMOVE", {
				guild_id: guild.id,
				user: m.user,
			});
		}
		return { status: 204 };
	});

	// interactions (no bot token on these routes)
	const recordResponse = (id: string, r: unknown) => {
		const list = fake.interactionResponses.get(id);
		if (!list) throw new DiscordError(404, 10062, "Unknown interaction");
		list.push(r);
	};
	const tokenToId = (token: string) => token.replace(/^itoken-/, "");
	/** Record a response real Discord would reject, then reject it the same way. */
	const reject = (
		route: string,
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
	const requireAcked = (route: string, id: string) => {
		const list = fake.interactionResponses.get(id);
		if (!list) reject(route, id, 404, 10062, "Unknown interaction");
		if (!list!.some((r) => r.kind === "callback"))
			reject(route, id, 404, 10015, "Unknown Webhook");
	};
	fake.route(
		"POST",
		"/interactions/:interaction_id/:token/callback",
		({ params, body }) => {
			const route = "POST /interactions/:interaction_id/:token/callback";
			const list = fake.interactionResponses.get(params.interaction_id);
			if (!list)
				throw new DiscordError(404, 10062, "Unknown interaction");
			if (list.some((r) => r.kind === "callback"))
				reject(
					route,
					params.interaction_id,
					400,
					40060,
					"Interaction has already been acknowledged.",
				);
			const created =
				fake.interactionCreatedAt.get(params.interaction_id) ??
				Date.now();
			if (Date.now() - created > fake.interactionDeadlineMs)
				reject(
					route,
					params.interaction_id,
					404,
					10062,
					"Unknown interaction",
				);
			// type 7 (UPDATE_MESSAGE) edits the message the component is on
			const source = fake.interactionMessages.get(params.interaction_id);
			if (body?.type === 4) checkMessageBody(body.data);
			if (body?.type === 8) checkChoices(body.data);
			if (body?.type === 9) checkModal(body.data);
			if (body?.type === 7 && source)
				checkMessageBody(body.data ?? {}, source);
			recordResponse(params.interaction_id, {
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
					params.interaction_id,
					body.data,
					body.type === 5,
				);
				if (reply) fake.replyMessages.set(params.interaction_id, reply);
			}
			return { status: 204 };
		},
	);
	fake.route(
		"PATCH",
		"/webhooks/:app/:token/messages/@original",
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
			return { status: 200, body: { id: snowflake(), ...body } };
		},
	);
	fake.route(
		"DELETE",
		"/webhooks/:app/:token/messages/@original",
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
	fake.route("POST", "/webhooks/:app/:token", ({ params, body }) => {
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
			if (reply && reply.flags & LOADING && !reply.deleted)
				return {
					status: 200,
					body: fake.applyEdit(reply, body ?? {}),
				};
			const msg = fake.storeReply(id, body);
			if (msg) return { status: 200, body: fake.messageToApi(msg) };
		}
		return { status: 200, body: { id: snowflake(), ...body } };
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
		"PATCH",
		"/webhooks/:app/:token/messages/:message_id",
		({ params, body }) => {
			const m = followupOr404(params.token, params.message_id);
			return { status: 200, body: fake.applyEdit(m, body ?? {}) };
		},
	);
	fake.route(
		"DELETE",
		"/webhooks/:app/:token/messages/:message_id",
		({ params }) => {
			fake.deleteStored(followupOr404(params.token, params.message_id));
			return { status: 204 };
		},
	);

	// feature routes

	// test commands: start a thread without a message (public thread, type 11)
	fake.route("POST", "/channels/:channel_id/threads", ({ params, body }) => {
		const parent = fake.channelOr404(params.channel_id);
		fake.requirePerm(parent, P.CreatePublicThreads);
		const guild = fake.guildOr404(parent.guild_id);
		const thread: FakeChannel = {
			id: snowflake(),
			guild_id: guild.id,
			name: body.name,
			type: body.type ?? 11,
			position: 0,
			permission_overwrites: [],
			last_message_id: null,
		};
		(thread as any).parent_id = parent.id;
		fake.channels.set(thread.id, thread);
		fake.names.set(thread.id, `thread:${body.name}`);
		const api = {
			...channelToApi(thread),
			parent_id: parent.id,
			owner_id: fake.botUser.id,
			thread_metadata: {
				archived: false,
				auto_archive_duration: body.auto_archive_duration ?? 1440,
				locked: false,
				archive_timestamp: new Date().toISOString(),
			},
			member_count: 1,
			message_count: 0,
		};
		fake.dispatchSoon("THREAD_CREATE", {
			...api,
			newly_created: true,
		});
		return { status: 201, body: api };
	});

	// emoji commands: one custom emoji of a guild
	fake.route("GET", "/guilds/:guild_id/emojis/:emoji_id", ({ params }) => {
		const guild = fake.guildOr404(params.guild_id);
		const emoji = ((guild as any).emojis ?? []).find(
			(e: any) => e.id === params.emoji_id,
		);
		if (!emoji) throw new DiscordError(404, 10014, "Unknown Emoji");
		return { status: 200, body: emojiToApi(emoji) };
	});

	// settings: emoji role restrictions (emoji restrict/unrestrict)
	fake.route(
		"PATCH",
		"/guilds/:guild_id/emojis/:emoji_id",
		({ params, body }) => {
			const guild = fake.guildOr404(params.guild_id);
			const emoji = ((guild as any).emojis ?? []).find(
				(e: any) => e.id === params.emoji_id,
			);
			if (!emoji) throw new DiscordError(404, 10014, "Unknown Emoji");
			if (
				!(
					guild.permissionsFor(fake.botUser.id) &
					P.ManageGuildExpressions
				)
			)
				throw new DiscordError(403, 50013, "Missing Permissions");
			if (body.name !== undefined) emoji.name = body.name;
			if (body.roles !== undefined) emoji.roles = [...body.roles];
			setImmediate(() => fake.sendEmojis(guild));
			return { status: 200, body: emojiToApi(emoji) };
		},
	);

	// tickets: users who reacted with an emoji (newest-first order not modelled)
	fake.route(
		"GET",
		"/channels/:channel_id/messages/:message_id/reactions/:emoji",
		({ params, query }) => {
			const channel = fake.channelOr404(params.channel_id);
			fake.requirePerm(channel, P.ViewChannel | P.ReadMessageHistory);
			const msg = fake.messageOr404(channel.id, params.message_id);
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
	// a user by id
	fake.route("GET", "/users/:user_id", ({ params }) => {
		if (params.user_id === fake.botUser.id)
			return { status: 200, body: fake.botUser };
		const user = [...fake.guilds.values()]
			.map((g) => g.members.get(params.user_id)?.user)
			.find(Boolean);
		if (!user) throw new DiscordError(404, 10013, "Unknown User");
		return { status: 200, body: user };
	});
}
