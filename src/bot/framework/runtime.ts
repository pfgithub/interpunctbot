// The framework wired to the running bot: guild state, settings, REST (src/transport/discord-rest.ts),
// the elements table, the timed events, the docs registry (src/docs/registry.ts) and the usage
// counters. The bot (src/bot/app.ts) builds it once; features never import this file.

import * as d from "discord-api-types/v10";
import type { DiscordRest } from "../../transport/discord-rest";
import type { GuildState } from "../../transport/guilds";
import type { TimedEvents } from "../../jobs/timed-events";
import type { Collectors } from "./events";
import type { UsageCounter } from "./usage";
import { globalConfig } from "../../config";
import { db } from "../../db/connection";
import { reportError } from "../../observability/report-error";
import { discordErrorCode } from "../../lib/discord-errors";
import {
	DocsRegistry,
	errorDocsPage,
	helpPage,
	topicPage,
	type RegisteredPage,
} from "../../docs/registry";
import { markupToDiscord } from "../../docs/markup/discord";
import { markupToPlain } from "../../docs/markup/plain";
import { HelpIndex } from "../../docs/help-index";
import { logger } from "../../observability/log";
import { FeatureRegistry, type Feature } from "./feature";
import { guildSettings } from "../features/settings/storage";
import type {
	DiscordUser,
	FetchedButton,
	GuildEmoji,
	Runtime,
} from "./context";
import { docsCommand } from "./docs";
import { ElementStore } from "./elements";
import { SensitivePictures } from "./sensitive";
import { Framework } from "./framework";
import { stripPosition, wireMentions } from "./message";
import { wireView, wireViewFiles } from "./view";
import type { RoleId } from "../../lib/snowflake";

const log = logger("sensitive pictures");

function userOf(cdn: DiscordRest["cdn"], u: d.APIUser): DiscordUser {
	return {
		id: u.id,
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

function guildEmoji(e: d.APIEmoji): GuildEmoji {
	return {
		id: e.id ?? "",
		name: e.name ?? "",
		animated: e.animated ?? false,
		roles: e.roles ?? [],
	};
}

export type FrameworkDeps = {
	rest: DiscordRest;
	guildState: GuildState;
	collectors: Collectors;
	timedEvents: TimedEvents;
	/** the bot process's usage counters (src/observability/command-usage.ts) */
	usage: UsageCounter;
	features: readonly Feature[];
};

/** The framework on the running bot, its docs, and its sensitive picture check. */
export function createFramework({
	rest,
	guildState,
	collectors,
	timedEvents,
	usage,
	features,
}: FrameworkDeps): {
	framework: Framework;
	docs: DocsRegistry;
	sensitivePictures: SensitivePictures;
} {
	const registry = new FeatureRegistry(features);
	const docs = createDocs(registry);
	const helpIndex = new HelpIndex(docs);
	/**
	 * The bot's messages with pictures Discord marks as sensitive are deleted (sensitive.ts);
	 * the bot (src/bot/app.ts) passes it the Message Update events.
	 */
	const sensitivePictures = new SensitivePictures(async (channelId, id) => {
		log.warn("deleting a message Discord marked as sensitive", {
			channel: channelId,
			message: id,
		});
		try {
			await rest.call("DELETE /channels/:channel/messages/:message", {
				params: { channel: channelId, message: id },
			});
		} catch (e) {
			// already deleted
			if (discordErrorCode(e) !== d.RESTJSONErrorCodes.UnknownMessage)
				throw e;
		}
	});

	const runtime: Runtime = {
		guilds: guildState,
		settings: guildSettings,
		discord: {
			async send(channelId, msg) {
				const sent = await rest.call(
					"POST /channels/:channel/messages",
					{
						params: { channel: channelId },
						body: wireView(
							msg,
						) as d.RESTPostAPIChannelMessageJSONBody,
						files: wireViewFiles(msg),
					},
				);
				await sensitivePictures.sent(channelId, sent);
				return { id: sent.id };
			},
			async edit(channelId, messageId, view) {
				const edited = await rest.call(
					"PATCH /channels/:channel/messages/:message",
					{
						params: { channel: channelId, message: messageId },
						body: wireView(view, { edit: true }),
						files: wireViewFiles(view),
					},
				);
				await sensitivePictures.sent(channelId, edited);
			},
			async editText(channelId, messageId, text) {
				await rest.call("PATCH /channels/:channel/messages/:message", {
					params: { channel: channelId, message: messageId },
					body: {
						content: text.markdown,
						allowed_mentions: wireMentions(text.pings),
					},
				});
			},
			async fetchMessage(channelId, messageId) {
				try {
					const m = await rest.call(
						"GET /channels/:channel/messages/:message",
						{ params: { channel: channelId, message: messageId } },
					);
					return {
						id: m.id,
						channelId: m.channel_id,
						authorId: m.author.id,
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
					if (
						(
							[
								d.RESTJSONErrorCodes.UnknownChannel,
								d.RESTJSONErrorCodes.UnknownMessage,
								d.RESTJSONErrorCodes.MissingAccess,
							] as number[]
						).includes(discordErrorCode(e) ?? 0)
					)
						return undefined;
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
						reason,
					}),
				),
			async messages(channelId, limit, before) {
				const list = await rest.call(
					"GET /channels/:channel/messages",
					{
						params: { channel: channelId },
						query:
							before === undefined
								? { limit }
								: { limit, before },
					},
				);
				return list.map((m) => ({ id: m.id, pinned: m.pinned }));
			},
			async deleteMessages(channelId, messageIds) {
				const [only] = messageIds;
				if (only !== undefined && messageIds.length === 1)
					await rest.call(
						"DELETE /channels/:channel/messages/:message",
						{
							params: { channel: channelId, message: only },
						},
					);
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
					reason,
				});
			},
			async createChannel(guildId, c) {
				const created = await rest.call(
					"POST /guilds/:guild/channels",
					{
						params: { guild: guildId },
						body: {
							name: c.name,
							type: c.type,
							parent_id: c.parentId,
							topic: c.topic,
							permission_overwrites: c.overwrites?.map((o) => ({
								id: o.id,
								type: o.type,
								allow: String(o.allow),
								deny: String(o.deny),
							})),
						},
					},
				);
				return { id: created.id };
			},
			async fetchChannel(channelId) {
				try {
					const c = await rest.call("GET /channels/:channel", {
						params: { channel: channelId },
					});
					return {
						id: c.id,
						guildId: ("guild_id" in c && c.guild_id) || undefined,
						type: c.type,
						name: c.name ?? undefined,
						topic: ("topic" in c && c.topic) || undefined,
					};
				} catch (e) {
					if (
						discordErrorCode(e) ===
						d.RESTJSONErrorCodes.UnknownChannel
					)
						return undefined;
					throw e;
				}
			},
			async editChannel(channelId, { overwrites, ...edit }, reason) {
				await rest.call("PATCH /channels/:channel", {
					params: { channel: channelId },
					body: {
						...edit,
						...(overwrites
							? {
									permission_overwrites: overwrites.map(
										(o) => ({
											id: o.id,
											type: o.type,
											allow: String(o.allow),
											deny: String(o.deny),
										}),
									),
								}
							: {}),
					},
					reason,
				});
			},
			async deleteChannel(channelId, reason) {
				await rest.call("DELETE /channels/:channel", {
					params: { channel: channelId },
					reason,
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
				return users.map((u) => u.id);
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
				return await runtime.discord.send(channel.id, view);
			},
			async member(guildId, userId) {
				try {
					const m = await rest.call(
						"GET /guilds/:guild/members/:user",
						{
							params: { guild: guildId, user: userId },
						},
					);
					return {
						user: userOf(rest.cdn, m.user),
						nick: m.nick ?? undefined,
						joinedAt: Date.parse(m.joined_at ?? ""),
						roles: m.roles as RoleId[],
					};
				} catch (e) {
					if (
						discordErrorCode(e) ===
						d.RESTJSONErrorCodes.UnknownMember
					)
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
					if (
						discordErrorCode(e) === d.RESTJSONErrorCodes.UnknownUser
					)
						return undefined;
					throw e;
				}
			},
			async addRole(guildId, userId, roleId, reason) {
				await rest.call(
					"PUT /guilds/:guild/members/:user/roles/:role",
					{
						params: { guild: guildId, user: userId, role: roleId },
						reason,
					},
				);
			},
			async removeRole(guildId, userId, roleId, reason) {
				await rest.call(
					"DELETE /guilds/:guild/members/:user/roles/:role",
					{
						params: { guild: guildId, user: userId, role: roleId },
						reason,
					},
				);
			},
			async roleMemberCounts(guildId) {
				const counts = await rest.call(
					"GET /guilds/:guild/roles/member-counts",
					{ params: { guild: guildId } },
				);
				return new Map(Object.entries(counts));
			},
			async ban(guildId, userId, reason) {
				await rest.call("PUT /guilds/:guild/bans/:user", {
					params: { guild: guildId, user: userId },
					body: {},
					reason,
				});
			},
		},
		elements: new ElementStore(db),
		docs: {
			page(path) {
				const page = docs.page(path);
				return (
					page && {
						...page.summaries,
						hidden: page.hidden,
						more: page.more !== undefined,
						panel: page.panel,
					}
				);
			},
			body: (path) => docs.page(path)?.body,
			commandPath: (name) => docs.commandPath(name),
			notice(name) {
				const cmd = registry.text.get(name.toLowerCase());
				return cmd && "notice" in cmd.docs
					? (ctx) => cmd.run(ctx, {})
					: undefined;
			},
			search: (typed) => helpIndex.search(typed),
			toDiscord: (dg, { slash, prefix }) =>
				markupToDiscord(docs, dg, {
					slash,
					prefix,
					botMention: `<@${guildState.botUserId ?? ""}>`,
				}),
			toPlain: (dg, command) => markupToPlain(docs, dg, command),
		},
		reportError,
		ownerIds: globalConfig.owners,
		usage,
		collectors,
		schedule: (guildId, kind, data, opts) =>
			timedEvents.queue(
				{
					guildId,
					key: opts.key,
					content: {
						kind: "feature",
						event: kind,
						guild: guildId,
						data,
					},
				},
				opts.in,
			),
		isScheduled: (key) => timedEvents.isScheduled(key),
		cancelScheduled: (key) => timedEvents.cancelByKey(key),
		now: () => Date.now(),
	};

	return {
		framework: new Framework(features, runtime, registry),
		docs,
		sensitivePictures,
	};
}

/**
 * The docs from the framework's registry: pages that aren't commands', then each command's
 * help page, and the commands as the docs describe them.
 */
function createDocs(registry: FeatureRegistry): DocsRegistry {
	const pages: RegisteredPage[] = [];
	for (const page of registry.docsPages.values()) {
		if ("error" in page) pages.push(errorDocsPage(page.path, page.error));
		else
			pages.push(
				topicPage(page.path, page.title, page.summary, page.short, {
					hidden: page.hidden,
					more: page.more,
					panel: page.panel,
				}),
			);
	}
	// a notice documents nothing: it only answers
	const commands = [
		...new Set([...registry.text.values(), ...registry.slash.values()]),
	]
		.filter((cmd) => !("notice" in cmd.docs))
		.map(docsCommand);
	for (const cmd of commands)
		if (cmd.page) pages.push(helpPage(cmd.page, cmd.name));
	return new DocsRegistry(pages, commands);
}

/** A fetched message's buttons, row by row, with the bot's custom_ids as it set them. */
function fetchedButtons(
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
