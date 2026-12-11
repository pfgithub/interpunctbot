// The framework wired to the running bot: guild state, settings, REST through @discordjs/core,
// the elements table, the old router's docs registry and the usage counters. index.ts and
// SlashCommandManager.ts use `framework`; features never import this file.

import type * as Discord from "discord.js";
import { core, guildState } from "../../../bot";
import Database from "../../Database";
import { globalConfig } from "../../config";
import { globalKnex } from "../../db";
import { reportError } from "../../fancy/lib/report_error";
import type Info from "../../Info";
import {
	addHelpDocsPage,
	globalCommandHelp,
	globalCommandNS,
	globalDocs,
} from "../../NewRouter";
import { dgToDiscord } from "../../parseDiscordDG";
import { ownGet } from "../../safekeys";
import { slashFormOfTextCommand } from "../../slashforms";
import { countInvocation, countResult } from "../../usage";
import { features } from "../features";
import type { Runtime } from "./context";
import { docsPath, helpData } from "./docs";
import { ElementStore } from "./elements";
import { textNameClashes } from "./feature";
import { Framework } from "./framework";
import { wireFiles, wireMessage } from "./message";
import type { TextMessage } from "./text";

const runtime: Runtime = {
	guilds: guildState,
	settings: (guildId) => new Database(guildId),
	discord: {
		async send(channelId, msg) {
			const sent = await core.api.channels.createMessage(channelId, {
				...wireMessage(msg),
				files: wireFiles(msg),
			});
			return { id: sent.id };
		},
		async react(channelId, messageId, emoji) {
			await core.api.channels.addMessageReaction(
				channelId,
				messageId,
				emoji,
			);
		},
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
		async edit(channelId, messageId, msg) {
			await core.api.channels.editMessage(channelId, messageId, {
				...wireMessage(msg),
				files: wireFiles(msg),
			});
		},
		async setSlowmode(channelId, seconds, reason) {
			await core.api.channels.edit(
				channelId,
				{ rate_limit_per_user: seconds },
				{ reason },
			);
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
	usage: { invocation: countInvocation, result: countResult },
	now: () => Date.now(),
};

export const framework = new Framework(features, runtime);

// help pages, the website's command pages and the slash forms shown in help
for (const cmd of new Set([
	...framework.registry.text.values(),
	...framework.registry.slash.values(),
])) {
	const path = docsPath(cmd);
	if (path === undefined) continue;
	const help = helpData(cmd);
	addHelpDocsPage(path, { ...help, title: cmd.name });
	globalCommandHelp[path] = { name: cmd.name, help };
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

/** A text command's message, for runTextCommand (until B3 moves messageCreate to core). */
export function textMessageOf(msg: Discord.Message): TextMessage {
	return {
		id: msg.id,
		channelId: msg.channel.id,
		guildId: msg.guild?.id,
		authorId: msg.author.id,
		roles:
			msg.member?.roles.cache
				.filter((r) => r.id !== msg.guild?.id)
				.map((r) => r.id) ?? [],
		content: msg.content,
		attachments: [...msg.attachments.values()].map((a) => ({
			url: a.url,
			filename: a.name,
			contentType: a.contentType ?? undefined,
		})),
		shouldAlert: () =>
			Date.now() - msg.createdTimestamp > 3000 ||
			msg.channel.lastMessageId !== msg.id,
	};
}
