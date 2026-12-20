// The Discord calls handlers may make (context.ts DiscordFacade), over the bot's REST
// client: each turns the framework's messages into Discord's JSON, and what comes back into
// the framework's types. Messages the bot sends with pictures go to the sensitive picture
// check (sensitive.ts).

import { markdownField, plainField } from "./wire-text";
import { Plain } from "./i18n";
import * as d from "discord-api-types/v10";
import type { DiscordRest } from "../../transport/discord-rest";
import { discordErrorCode } from "../../lib/discord-errors";
import type {
	RoleId,
	ChannelId,
	MessageId,
	GuildId,
	UserId,
} from "../../lib/snowflake";
import type {
	DiscordFacade,
	DiscordUser,
	FetchedButton,
	GuildEmoji,
} from "./context";
import type { SensitivePictures } from "./sensitive";
import type { Overwrite } from "../../transport/guilds";
import { stripPosition, wireFiles, wireMentions } from "./message";
import { wireView } from "./view";

function userOf(cdn: DiscordRest["cdn"], u: d.APIUser): DiscordUser {
	return {
		id: u.id as UserId,
		username: u.username,
		globalName: u.global_name ?? undefined,
		discriminator: u.discriminator,
		avatarUrl: u.avatar
			? cdn.avatar(u.id, u.avatar)
			: cdn.defaultAvatar(
					u.discriminator === "0"
						? Number((BigInt(u.id) >> 22n) % 6n)
						: Number(u.discriminator) % 5,
				),
	};
}

/** A permission overwrite as Discord's JSON: its bits as decimal strings. */
function wireOverwrite(o: Overwrite): d.RESTAPIChannelPatchOverwrite {
	return {
		id: o.id,
		type: o.type,
		allow: String(o.allow),
		deny: String(o.deny),
	};
}

/**
 * A channel's name or topic: a catalog text as plain text, with its tree for the string
 * review (plainField); a string of the bot's own (like ticket-<id>) as it is.
 */
function nameField<K extends string>(
	field: K,
	value: Plain | string,
): { [P in K]: string };
function nameField<K extends string>(
	field: K,
	value: Plain | string | undefined,
): { [P in K]?: string };
function nameField<K extends string>(
	field: K,
	value: Plain | string | undefined,
): { [P in K]?: string } {
	if (value instanceof Plain) return plainField(field, value);
	return value === undefined
		? {}
		: ({ [field]: value } as { [P in K]?: string });
}

/** What fetching a message the bot can't see (any more) answers. */
const GONE_MESSAGE: ReadonlySet<unknown> = new Set([
	d.RESTJSONErrorCodes.UnknownChannel,
	d.RESTJSONErrorCodes.UnknownMessage,
	d.RESTJSONErrorCodes.MissingAccess,
]);

function guildEmoji(e: d.APIEmoji): GuildEmoji {
	return {
		id: e.id ?? "",
		name: e.name ?? "",
		animated: e.animated ?? false,
		roles: (e.roles ?? []) as RoleId[],
	};
}

/**
 * A message's buttons (fetched, or the one an interaction came from), row by row, with the
 * bot's custom_ids as it set them.
 */
export function fetchedButtons(
	rows: readonly d.APIMessageTopLevelComponent[],
): FetchedButton[][] {
	const out: FetchedButton[][] = [];
	for (const row of rows) {
		// a box's rows too (a fancy message may put buttons in one)
		if (row.type === d.ComponentType.Container) {
			out.push(...fetchedButtons(row.components));
			continue;
		}
		if (row.type !== d.ComponentType.ActionRow) continue;
		const buttons: FetchedButton[] = [];
		for (const c of row.components) {
			if (c.type !== d.ComponentType.Button) continue;
			const b: FetchedButton = { style: c.style };
			if ("label" in c && c.label) b.label = c.label;
			if ("emoji" in c && c.emoji)
				b.emoji = c.emoji.id
					? `<:${c.emoji.name ?? "emoji"}:${c.emoji.id}>`
					: (c.emoji.name ?? "");
			if ("custom_id" in c) b.customId = stripPosition(c.custom_id);
			if ("url" in c) b.url = c.url;
			buttons.push(b);
		}
		out.push(buttons);
	}
	return out;
}

/**
 * The facade over `rest`; messages it sends or edits are checked by `sensitivePictures`.
 * The ids in Discord's responses are branded here (src/lib/snowflake.ts).
 */
export function createDiscordFacade(
	rest: DiscordRest,
	sensitivePictures: SensitivePictures,
): DiscordFacade {
	const facade: DiscordFacade = {
		async send(channelId, msg, opts) {
			const body = wireView(msg);
			const post = () =>
				rest.call("POST /channels/:channel/messages", {
					params: { channel: channelId },
					body,
					files: wireFiles(msg),
				});
			const sent = await post().catch((e: unknown) => {
				// replying needs Read Message History, which posting a message doesn't
				if (
					!body.message_reference ||
					discordErrorCode(e) !==
						d.RESTJSONErrorCodes
							.CannotReplyWithoutPermissionToReadMessageHistory
				)
					throw e;
				delete body.message_reference;
				delete body.allowed_mentions.replied_user;
				return post();
			});
			await sensitivePictures.sent(channelId, sent, opts?.ifMarked);
			return { id: sent.id as MessageId };
		},
		async edit(channelId, messageId, view) {
			const edited = await rest.call(
				"PATCH /channels/:channel/messages/:message",
				{
					params: { channel: channelId, message: messageId },
					body: wireView(view, { edit: true }),
					files: wireFiles(view),
				},
			);
			await sensitivePictures.sent(channelId, edited);
		},
		async editInteractionReply({ app, token }, view) {
			await rest.call("PATCH /webhooks/:app/:token/messages/:message", {
				params: { app, token, message: "@original" },
				body: wireView(view, { edit: true }),
				files: wireFiles(view),
			});
		},
		async editText(channelId, messageId, text) {
			await rest.call("PATCH /channels/:channel/messages/:message", {
				params: { channel: channelId, message: messageId },
				body: {
					...markdownField("content", text),
					allowed_mentions: wireMentions(text.pings),
				},
			});
		},
		async fetchGuildName(guildId) {
			const g = await rest.call("GET /guilds/:guild", {
				params: { guild: guildId },
			});
			return g.name;
		},
		async fetchMessage(channelId, messageId) {
			try {
				const m = await rest.call(
					"GET /channels/:channel/messages/:message",
					{ params: { channel: channelId, message: messageId } },
				);
				return {
					id: m.id as MessageId,
					channelId: m.channel_id as ChannelId,
					authorId: m.author.id as UserId,
					content: m.content,
					reactions: (m.reactions ?? []).map((r) => ({
						emoji: r.emoji.id
							? `${r.emoji.name ?? ""}:${r.emoji.id}`
							: (r.emoji.name ?? ""),
						count: r.count,
					})),
					buttons: fetchedButtons(m.components ?? []),
					...((m.flags ?? 0) & d.MessageFlags.IsComponentsV2
						? { layout: m.components ?? [] }
						: { rows: m.components ?? [] }),
				};
			} catch (e) {
				// Unknown Channel, Unknown Message, Missing Access
				if (GONE_MESSAGE.has(discordErrorCode(e))) return undefined;
				throw e;
			}
		},
		async react(channelId, messageId, emoji) {
			await rest.call(
				"PUT /channels/:channel/messages/:message/reactions/:emoji/@me",
				{
					params: {
						channel: channelId,
						message: messageId,
						emoji,
					},
				},
			);
		},
		async unreact(channelId, messageId, emoji) {
			await rest.call(
				"DELETE /channels/:channel/messages/:message/reactions/:emoji/@me",
				{
					params: {
						channel: channelId,
						message: messageId,
						emoji,
					},
				},
			);
		},
		async typing(channelId) {
			await rest.call("POST /channels/:channel/typing", {
				params: { channel: channelId },
			});
		},
		emoji: async (guildId, emojiId) =>
			guildEmoji(
				await rest.call("GET /guilds/:guild/emojis/:emoji", {
					params: { guild: guildId, emoji: emojiId },
				}),
			),
		setEmojiRoles: async (guildId, emojiId, roles, reason) =>
			guildEmoji(
				await rest.call("PATCH /guilds/:guild/emojis/:emoji", {
					params: { guild: guildId, emoji: emojiId },
					body: { roles: [...roles] },
					...plainField("reason", reason),
				}),
			),
		async messages(channelId, limit, before) {
			const list = await rest.call("GET /channels/:channel/messages", {
				params: { channel: channelId },
				query: before === undefined ? { limit } : { limit, before },
			});
			return list.map((m) => ({
				id: m.id as MessageId,
				pinned: m.pinned,
				authorId: m.author.id as UserId,
				bot: m.author.bot === true || m.webhook_id !== undefined,
				content: m.content,
			}));
		},
		async deleteMessages(channelId, messageIds) {
			const [only] = messageIds;
			if (only !== undefined && messageIds.length === 1)
				await rest.call("DELETE /channels/:channel/messages/:message", {
					params: { channel: channelId, message: only },
				});
			else if (messageIds.length > 1)
				await rest.call(
					"POST /channels/:channel/messages/bulk-delete",
					{
						params: { channel: channelId },
						body: { messages: [...messageIds] },
					},
				);
		},
		async setSlowmode(channelId, seconds, reason) {
			await rest.call("PATCH /channels/:channel", {
				params: { channel: channelId },
				body: { rate_limit_per_user: seconds },
				...plainField("reason", reason),
			});
		},
		async createChannel(guildId, c) {
			const created = await rest.call("POST /guilds/:guild/channels", {
				params: { guild: guildId },
				body: {
					...nameField("name", c.name),
					type: c.type,
					parent_id: c.parentId,
					...nameField("topic", c.topic),
					permission_overwrites: c.overwrites?.map(wireOverwrite),
				},
			});
			return { id: created.id as ChannelId };
		},
		async createForumPost(forumId, name, starter) {
			const created = await rest.call("POST /channels/:channel/threads", {
				params: { channel: forumId },
				body: {
					...nameField("name", name),
					message: wireView(starter),
				},
			});
			return { id: created.id as ChannelId };
		},
		async fetchChannel(channelId) {
			try {
				const c = await rest.call("GET /channels/:channel", {
					params: { channel: channelId },
				});
				return {
					id: c.id as ChannelId,
					guildId:
						(("guild_id" in c && c.guild_id) as
							GuildId | undefined) || undefined,
					type: c.type,
					name: c.name ?? undefined,
					topic: ("topic" in c && c.topic) || undefined,
					categoryId:
						(("parent_id" in c && c.parent_id) as
							ChannelId | undefined) || undefined,
					slowmode:
						("rate_limit_per_user" in c && c.rate_limit_per_user) ||
						0,
				};
			} catch (e) {
				if (discordErrorCode(e) === d.RESTJSONErrorCodes.UnknownChannel)
					return undefined;
				throw e;
			}
		},
		async editChannel(channelId, { overwrites, name, topic }, reason) {
			await rest.call("PATCH /channels/:channel", {
				params: { channel: channelId },
				body: {
					...nameField("name", name),
					...nameField("topic", topic),
					...(overwrites
						? {
								permission_overwrites:
									overwrites.map(wireOverwrite),
							}
						: {}),
				},
				...plainField("reason", reason),
			});
		},
		async deleteChannel(channelId, reason) {
			await rest.call("DELETE /channels/:channel", {
				params: { channel: channelId },
				...plainField("reason", reason),
			});
		},
		async reactionUsers(channelId, messageId, emoji, limit) {
			const users = await rest.call(
				"GET /channels/:channel/messages/:message/reactions/:emoji",
				{
					params: {
						channel: channelId,
						message: messageId,
						emoji,
					},
					query: { limit },
				},
			);
			return users.map((u) => u.id as UserId);
		},
		async removeReaction(channelId, messageId, emoji, userId) {
			await rest.call(
				"DELETE /channels/:channel/messages/:message/reactions/:emoji/:user",
				{
					params: {
						channel: channelId,
						message: messageId,
						emoji,
						user: userId,
					},
				},
			);
		},
		async dm(userId, view) {
			const channel = await rest.call("POST /users/@me/channels", {
				body: { recipient_id: userId },
			});
			return await facade.send(channel.id as ChannelId, view);
		},
		async member(guildId, userId) {
			try {
				const m = await rest.call("GET /guilds/:guild/members/:user", {
					params: { guild: guildId, user: userId },
				});
				return {
					user: userOf(rest.cdn, m.user),
					nick: m.nick ?? undefined,
					joinedAt: Date.parse(m.joined_at ?? ""),
					roles: m.roles as RoleId[],
				};
			} catch (e) {
				if (discordErrorCode(e) === d.RESTJSONErrorCodes.UnknownMember)
					return undefined;
				throw e;
			}
		},
		async user(userId) {
			try {
				return userOf(
					rest.cdn,
					await rest.call("GET /users/:user", {
						params: { user: userId },
					}),
				);
			} catch (e) {
				if (discordErrorCode(e) === d.RESTJSONErrorCodes.UnknownUser)
					return undefined;
				throw e;
			}
		},
		async addRole(guildId, userId, roleId, reason) {
			await rest.call("PUT /guilds/:guild/members/:user/roles/:role", {
				params: { guild: guildId, user: userId, role: roleId },
				...plainField("reason", reason),
			});
		},
		async removeRole(guildId, userId, roleId, reason) {
			await rest.call("DELETE /guilds/:guild/members/:user/roles/:role", {
				params: { guild: guildId, user: userId, role: roleId },
				...plainField("reason", reason),
			});
		},
		async roleMemberCounts(guildId) {
			const counts = await rest.call(
				"GET /guilds/:guild/roles/member-counts",
				{ params: { guild: guildId } },
			);
			return new Map(
				Object.entries(counts).map(([id, n]) => [id as RoleId, n]),
			);
		},
		async ban(guildId, userId, reason) {
			await rest.call("PUT /guilds/:guild/bans/:user", {
				params: { guild: guildId, user: userId },
				body: {},
				...plainField("reason", reason),
			});
		},
		async unban(guildId, userId, reason) {
			await rest.call("DELETE /guilds/:guild/bans/:user", {
				params: { guild: guildId, user: userId },
				...plainField("reason", reason),
			});
		},
	};
	return facade;
}
