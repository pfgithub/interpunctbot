// The framework wired to the running bot: guild state, settings, REST through @discordjs/core,
// the elements table, the old router's docs registry and the usage counters. index.ts and
// SlashCommandManager.ts use `framework`; features never import this file.

import type * as d from "discord-api-types/v10";
import { core, guildState } from "../../../bot";
import { collectors } from "../../collectors";
import Database from "../../Database";
import { globalConfig } from "../../config";
import { globalKnex } from "../../db";
import { setFeatureEventRunner } from "../../fancy/lib/event_eval";
import { discordErrorCode, reportError } from "../../fancy/lib/report_error";
import { isEventScheduled, queueEvent } from "../../fancy/lib/TimedEventsAt2";
import type Info from "../../Info";
import {
	addDocsWebPage,
	commandDocsPath,
	addErrorDocsPage,
	addHelpDocsPage,
	globalCommandHelp,
	frameworkCommandDocsPaths,
	globalCommandNS,
	globalDocs,
} from "../../NewRouter";
import { dgToDiscord } from "../../parseDiscordDG";
import { ownGet } from "../../safekeys";
import { slashFormOfTextCommand } from "../../slashforms";
import { countEvent, countInvocation, countResult } from "../../usage";
import { features } from "../features";
import type { DiscordUser, GuildEmoji, Runtime } from "./context";
import { docsPath, helpData } from "./docs";
import { ElementStore } from "./elements";
import { textNameClashes } from "./feature";
import { Framework } from "./framework";
import { wireMentions } from "./message";
import { wireView, wireViewFiles } from "./view";

function userOf(u: d.APIUser): DiscordUser {
	const cdn = core.rest.cdn;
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

const runtime: Runtime = {
	guilds: guildState,
	settings: (guildId) => new Database(guildId),
	discord: {
		async send(channelId, msg) {
			const sent = await core.api.channels.createMessage(channelId, {
				...(wireView(msg) as d.RESTPostAPIChannelMessageJSONBody),
				files: wireViewFiles(msg),
			});
			return { id: sent.id };
		},
		async edit(channelId, messageId, view) {
			await core.api.channels.editMessage(channelId, messageId, {
				...(wireView(view, {
					edit: true,
				}) as d.RESTPatchAPIChannelMessageJSONBody),
				files: wireViewFiles(view),
			});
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
				};
			} catch (e) {
				// Unknown Channel, Unknown Message, Missing Access
				if ([10003, 10008, 50001].includes(discordErrorCode(e) ?? 0))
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
			if (messageIds.length === 1)
				await core.api.channels.deleteMessage(channelId, messageIds[0]);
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
		async editChannel(channelId, edit, reason) {
			await core.api.channels.edit(channelId, edit, { reason });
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
					user: userOf(m.user),
					nick: m.nick ?? undefined,
					joinedAt: Date.parse(m.joined_at ?? ""),
					roles: m.roles,
				};
			} catch (e) {
				if (discordErrorCode(e) === 10007) return undefined; // Unknown Member
				throw e;
			}
		},
		async setMemberRoles(guildId, userId, roles, reason) {
			await core.api.guilds.editMember(
				guildId,
				userId,
				{ roles: [...roles] },
				{ reason },
			);
		},
		async user(userId) {
			try {
				return userOf(await core.api.users.get(userId));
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
			const counts = await core.api.guilds.getRoleMemberCounts(guildId);
			return new Map(Object.entries(counts));
		},
	},
	elements: new ElementStore(() => {
		if (!globalKnex) throw new Error("no database configured");
		return globalKnex;
	}),
	docs: {
		page(path) {
			const page = ownGet(globalDocs, path);
			return page && page.summaries;
		},
		body: (path) => ownGet(globalDocs, path)?.body,
		commandPath: commandDocsPath,
		toDiscord(dg, { slash, prefix }) {
			// the DG renderer reads only these from an Info
			const info = {
				raw_interaction: slash ? {} : undefined,
				prefix,
				atme: `<@${guildState.botUserId ?? ""}>`,
			};
			return dgToDiscord(dg, info as unknown as Info);
		},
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
		queueEvent(
			{
				for_guild: guildId,
				search: opts.search,
				content: { kind: "feature", event: kind, guild: guildId, data },
			},
			opts.in,
		),
	isScheduled: isEventScheduled,
	now: () => Date.now(),
};

export const framework = new Framework(features, runtime);
setFeatureEventRunner((guildId, kind, data, due) =>
	framework.runTimedEvent(guildId, kind, data, due),
);

// pages that aren't commands', then help pages, the website's command pages and the slash
// forms shown in help
for (const page of framework.registry.docsPages.values()) {
	if ("error" in page) addErrorDocsPage(page.path, page.error);
	else addDocsWebPage(page.path, page.title, page.summary, page.body);
}
for (const cmd of new Set([
	...framework.registry.text.values(),
	...framework.registry.slash.values(),
])) {
	const path = docsPath(cmd);
	if (path === undefined) continue;
	const help = helpData(cmd);
	addHelpDocsPage(path, { ...help, title: cmd.name });
	globalCommandHelp[path] = { name: cmd.name, help };
	for (const name of [cmd.name, ...cmd.textNames])
		if (!frameworkCommandDocsPaths.has(name))
			frameworkCommandDocsPaths.set(name, path);
	if (cmd.slashPath && !slashFormOfTextCommand.has(cmd.name))
		slashFormOfTextCommand.set(cmd.name, "/" + cmd.slashPath.join(" "));
}

// Old commands register while modules load (index.ts's own included), so their names are
// all known on the first tick, when NewRouter also stops taking registrations. A clash
// throws there and stops the bot from starting.
setTimeout(() => {
	const clashes = textNameClashes(
		framework.registry.text.keys(),
		Object.keys(globalCommandNS),
	);
	if (clashes.length)
		throw new Error("text commands defined twice: " + clashes.join(", "));
}, 0);
