// The framework wired to the running bot: guild state, settings, REST through @discordjs/core,
// the elements table, the old router's docs registry and the usage counters. index.ts and
// SlashCommandManager.ts use `framework`; features never import this file.

import type { APIEmoji } from "discord-api-types/v10";
import type * as Discord from "discord.js";
import { core, guildState } from "../../../bot";
import Database from "../../Database";
import { globalConfig } from "../../config";
import { globalKnex } from "../../db";
import { reportError } from "../../fancy/lib/report_error";
import type Info from "../../Info";
import {
	addDocsWebPage,
	addErrorDocsPage,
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
import type { GuildEmoji, Runtime } from "./context";
import { docsPath, helpData } from "./docs";
import { ElementStore } from "./elements";
import { textNameClashes } from "./feature";
import { Framework } from "./framework";
import { wireMessage } from "./message";
import type { TextMessage } from "./text";

function guildEmoji(e: APIEmoji): GuildEmoji {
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
			const sent = await core.api.channels.createMessage(
				channelId,
				wireMessage(msg),
			);
			return { id: sent.id };
		},
		async react(channelId, messageId, emoji) {
			await core.api.channels.addMessageReaction(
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
		commandPath(name) {
			const cmd = framework.registry.text.get(name);
			return cmd
				? docsPath(cmd)
				: ownGet(globalCommandNS, name)?.docsPath;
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
		shouldAlert: () =>
			Date.now() - msg.createdTimestamp > 3000 ||
			msg.channel.lastMessageId !== msg.id,
	};
}
