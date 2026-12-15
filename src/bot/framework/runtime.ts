// The framework wired to the running bot: guild state, settings, REST through @discordjs/core,
// the elements table, the timed events, the docs registry (src/docs/registry.ts) and the usage
// counters. The bot (src/bot/app.ts) builds it once; features never import this file.

import type * as d from "discord-api-types/v10";
import type { Core } from "../../transport/core";
import type { GuildState } from "../../transport/guilds";
import type { TimedEvents } from "../../jobs/timed-events";
import type { Collectors } from "./events";
import { globalConfig } from "../../config";
import { globalKnex } from "../../db/knex";
import {
	discordErrorCode,
	reportError,
} from "../../observability/report-error";
import {
	addDocsWebPage,
	commandDocsPath,
	addErrorDocsPage,
	addHelpDocsPage,
	closeDocsRegistration,
	globalCommandHelp,
	frameworkCommandDocsPaths,
	globalDocs,
	pagelessCommands,
} from "../../docs/registry";
import { markupToDiscord } from "../../docs/markup/discord";
import { confirmAllDocs } from "../../docs/confirm";
import { searchHelp } from "../../docs/help-index";
import { ownGet } from "../../lib/safekeys";
import { log } from "../../observability/log";
import { slashFormOfTextCommand } from "../../docs/slash-forms";
import {
	countEvent,
	countInvocation,
	countResult,
} from "../../observability/command-usage";
import type { Feature } from "./feature";
import { guildSettings } from "../features/settings/storage";
import type {
	DiscordUser,
	FetchedButton,
	GuildEmoji,
	Runtime,
} from "./context";
import { docsPath, helpData } from "./docs";
import { ElementStore } from "./elements";
import { SensitivePictures } from "./sensitive";
import { Framework } from "./framework";
import { stripPosition, wireMentions } from "./message";
import { wireView, wireViewFiles } from "./view";

function userOf(cdn: Core["rest"]["cdn"], u: d.APIUser): DiscordUser {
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
	core: Core;
	guildState: GuildState;
	collectors: Collectors;
	timedEvents: TimedEvents;
	features: readonly Feature[];
};

/** The framework on the running bot, and its sensitive picture check. */
export function createFramework({
	core,
	guildState,
	collectors,
	timedEvents,
	features,
}: FrameworkDeps): {
	framework: Framework;
	sensitivePictures: SensitivePictures;
} {
	/**
	 * The bot's messages with pictures Discord marks as sensitive are deleted (sensitive.ts);
	 * the bot (src/bot/app.ts) passes it the Message Update events.
	 */
	const sensitivePictures = new SensitivePictures(async (channelId, id) => {
		log.warn(
			"deleting a message whose picture Discord marked as sensitive",
			{
				channel: channelId,
				message: id,
			},
		);
		try {
			await core.api.channels.deleteMessage(channelId, id);
		} catch (e) {
			// already deleted
			if (discordErrorCode(e) !== 10008) throw e;
		}
	});

	const runtime: Runtime = {
		guilds: guildState,
		settings: guildSettings,
		discord: {
			async send(channelId, msg) {
				const sent = await core.api.channels.createMessage(channelId, {
					...(wireView(msg) as d.RESTPostAPIChannelMessageJSONBody),
					files: wireViewFiles(msg),
				});
				await sensitivePictures.sent(channelId, sent);
				return { id: sent.id };
			},
			async edit(channelId, messageId, view) {
				const edited = await core.api.channels.editMessage(
					channelId,
					messageId,
					{
						...(wireView(view, {
							edit: true,
						}) as d.RESTPatchAPIChannelMessageJSONBody),
						files: wireViewFiles(view),
					},
				);
				await sensitivePictures.sent(channelId, edited);
			},
			async editText(channelId, messageId, text) {
				await core.api.channels.editMessage(channelId, messageId, {
					content: text.markdown,
					allowed_mentions: wireMentions(text.pings),
				});
			},
			async fetchMessage(channelId, messageId) {
				try {
					const m = await core.api.channels.getMessage(
						channelId,
						messageId,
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
						...((m.flags ?? 0) & (1 << 15)
							? { layout: m.components ?? [] }
							: { rows: m.components ?? [] }),
					};
				} catch (e) {
					// Unknown Channel, Unknown Message, Missing Access
					if (
						[10003, 10008, 50001].includes(discordErrorCode(e) ?? 0)
					)
						return undefined;
					throw e;
				}
			},
			async react(channelId, messageId, emoji) {
				await core.api.channels.addMessageReaction(
					channelId,
					messageId,
					emoji,
				);
			},
			async unreact(channelId, messageId, emoji) {
				await core.api.channels.deleteOwnMessageReaction(
					channelId,
					messageId,
					emoji,
				);
			},
			async typing(channelId) {
				await core.api.channels.showTyping(channelId);
			},
			emoji: async (guildId, emojiId) =>
				guildEmoji(await core.api.guilds.getEmoji(guildId, emojiId)),
			setEmojiRoles: async (guildId, emojiId, roles, reason) =>
				guildEmoji(
					await core.api.guilds.editEmoji(
						guildId,
						emojiId,
						{ roles: [...roles] },
						{ reason },
					),
				),
			async messages(channelId, limit) {
				const list = await core.api.channels.getMessages(channelId, {
					limit,
				});
				return list.map((m) => ({ id: m.id, pinned: m.pinned }));
			},
			async deleteMessages(channelId, messageIds) {
				const [only] = messageIds;
				if (only !== undefined && messageIds.length === 1)
					await core.api.channels.deleteMessage(channelId, only);
				else if (messageIds.length > 1)
					await core.api.channels.bulkDeleteMessages(channelId, [
						...messageIds,
					]);
			},
			async setSlowmode(channelId, seconds, reason) {
				await core.api.channels.edit(
					channelId,
					{ rate_limit_per_user: seconds },
					{ reason },
				);
			},
			async createChannel(guildId, c) {
				const created = await core.api.guilds.createChannel(guildId, {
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
				});
				return { id: created.id };
			},
			async fetchChannel(channelId) {
				try {
					const c = await core.api.channels.get(channelId);
					return {
						id: c.id,
						guildId: ("guild_id" in c && c.guild_id) || undefined,
						type: c.type,
						name: c.name ?? undefined,
						topic: ("topic" in c && c.topic) || undefined,
					};
				} catch (e) {
					if (discordErrorCode(e) === 10003) return undefined; // Unknown Channel
					throw e;
				}
			},
			async editChannel(channelId, { overwrites, ...edit }, reason) {
				await core.api.channels.edit(
					channelId,
					{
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
					{ reason },
				);
			},
			async deleteChannel(channelId, reason) {
				await core.api.channels.delete(channelId, { reason });
			},
			async reactionUsers(channelId, messageId, emoji, limit) {
				const users = await core.api.channels.getMessageReactions(
					channelId,
					messageId,
					emoji,
					{ limit },
				);
				return users.map((u) => u.id);
			},
			async removeReaction(channelId, messageId, emoji, userId) {
				await core.api.channels.deleteUserMessageReaction(
					channelId,
					messageId,
					emoji,
					userId,
				);
			},
			async dm(userId, view) {
				const channel = await core.api.users.createDM(userId);
				return await runtime.discord.send(channel.id, view);
			},
			async member(guildId, userId) {
				try {
					const m = await core.api.guilds.getMember(guildId, userId);
					return {
						user: userOf(core.rest.cdn, m.user),
						nick: m.nick ?? undefined,
						joinedAt: Date.parse(m.joined_at ?? ""),
						roles: m.roles,
					};
				} catch (e) {
					if (discordErrorCode(e) === 10007) return undefined; // Unknown Member
					throw e;
				}
			},
			async user(userId) {
				try {
					return userOf(
						core.rest.cdn,
						await core.api.users.get(userId),
					);
				} catch (e) {
					if (discordErrorCode(e) === 10013) return undefined; // Unknown User
					throw e;
				}
			},
			async addRole(guildId, userId, roleId, reason) {
				await core.api.guilds.addRoleToMember(guildId, userId, roleId, {
					reason,
				});
			},
			async removeRole(guildId, userId, roleId, reason) {
				await core.api.guilds.removeRoleFromMember(
					guildId,
					userId,
					roleId,
					{
						reason,
					},
				);
			},
			async roleMemberCounts(guildId) {
				const counts =
					await core.api.guilds.getRoleMemberCounts(guildId);
				return new Map(Object.entries(counts));
			},
			async ban(guildId, userId, reason) {
				await core.api.guilds.banUser(guildId, userId, {}, { reason });
			},
		},
		elements: new ElementStore(() => {
			if (!globalKnex) throw new Error("no database configured");
			return globalKnex;
		}),
		docs: {
			page(path) {
				const page = ownGet(globalDocs, path);
				return (
					page && {
						...page.summaries,
						hidden: page.hidden,
						more: page.more !== undefined,
						panel: page.panel,
					}
				);
			},
			body: (path) => ownGet(globalDocs, path)?.body,
			commandPath: commandDocsPath,
			search: (typed) => searchHelp(typed),
			toDiscord: (dg, { slash, prefix }) =>
				markupToDiscord(dg, {
					slash,
					prefix,
					atme: `<@${guildState.botUserId ?? ""}>`,
				}),
		},
		reportError,
		ownerIds: globalConfig.owners,
		usage: {
			invocation: countInvocation,
			result: countResult,
			event: countEvent,
		},
		collectors,
		schedule: (guildId, kind, data, opts) =>
			timedEvents.queue(
				{
					for_guild: guildId,
					search: opts.search,
					content: {
						kind: "feature",
						event: kind,
						guild: guildId,
						data,
					},
				},
				opts.in,
			),
		isScheduled: (search) => timedEvents.isScheduled(search),
		now: () => Date.now(),
	};

	return { framework: new Framework(features, runtime), sensitivePictures };
}

/**
 * Fill the docs registry from the framework: pages that aren't commands', then help pages,
 * the website's command pages and the slash forms shown in help. Once, before the docs are read.
 */
export function registerDocs(framework: Framework): void {
	for (const page of framework.registry.docsPages.values()) {
		if ("error" in page) addErrorDocsPage(page.path, page.error);
		else
			addDocsWebPage(page.path, page.title, page.summary, page.short, {
				hidden: page.hidden,
				more: page.more,
				panel: page.panel,
			});
	}
	for (const cmd of new Set([
		...framework.registry.text.values(),
		...framework.registry.slash.values(),
	])) {
		const path = docsPath(cmd);
		if (path === undefined) {
			pagelessCommands.add(cmd.name);
			continue;
		}
		const help = helpData(cmd);
		addHelpDocsPage(path, { ...help, title: cmd.name });
		globalCommandHelp[path] = { name: cmd.name, help };
		for (const name of [cmd.name, ...cmd.textNames])
			if (!frameworkCommandDocsPaths.has(name))
				frameworkCommandDocsPaths.set(name, path);
		if (cmd.slashPath && !slashFormOfTextCommand.has(cmd.name))
			slashFormOfTextCommand.set(cmd.name, "/" + cmd.slashPath.join(" "));
	}
	confirmAllDocs();
	closeDocsRegistration();
}

/** A fetched message's buttons, row by row, with the bot's custom_ids as it set them. */
function fetchedButtons(
	rows: readonly d.APIMessageTopLevelComponent[],
): FetchedButton[][] {
	const out: FetchedButton[][] = [];
	for (const row of rows) {
		// a box's rows too (a fancy message may put buttons in one)
		if (row.type === (17 as d.ComponentType.Container)) {
			out.push(...fetchedButtons(row.components));
			continue;
		}
		if (row.type !== (1 as d.ComponentType.ActionRow)) continue;
		const buttons: FetchedButton[] = [];
		for (const c of row.components) {
			if (c.type !== (2 as d.ComponentType.Button)) continue;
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
