import * as Discord from "discord.js";
import * as d from "discord-api-types/v10";

import client, { core, guildState } from "./bot";
import "./src/commands/about";
import "./src/commands/channelmanagement";
import "./src/commands/emoji";
import "./src/commands/fun";
import "./src/commands/help";
import "./src/commands/logging";
import "./src/commands/quote";
import "./src/commands/settings";
import "./src/commands/speedrun";
import "./src/commands/test";
import "./src/commands/role";
import "./src/commands/apdocs";
import "./src/commands/customcommands";
import {
	onMessageReactionAdd as ticketMessageReactionAdd,
	onMessage as ticketMessage,
} from "./src/commands/ticket";
import { globalConfig } from "./src/config";
import Database from "./src/Database";
import Info from "./src/Info";
import * as nr from "./src/NewRouter";
import { sendPinBottom } from "./src/commands/pinbottom";

import * as SlashCommandManager from "./src/SlashCommandManager";
import { framework, textMessageOf } from "./src/bot/framework/runtime";
import { stopTimedEvents } from "./src/fancy/lib/TimedEventsAt2";
import {
	discordErrorCode,
	reportError,
	startErrorReportRetention,
} from "./src/fancy/lib/report_error";
import { startGameRetention } from "./src/retention";
import { startStats } from "./src/stats";
import {
	cancelGuildDeletion,
	type GuildDeletionDeps,
	scheduleGuildDeletion,
	startGuildDeletionSweep,
} from "./src/guildDeletion";
import { Routes } from "discord.js";
import {
	countEvent,
	countInvocation,
	countResult,
	flushUsage,
	startUsage,
	type InvocationKind,
} from "./src/usage";
import { log, setLogShard } from "./src/log";
import * as metrics from "./src/metrics";
import { isFirstProcess, processId } from "./src/transport/edge-client";
import { ilt, logCommand, markServerStart, perr } from "./src/lib/errors";
import { updateActivity } from "./src/events/activity";
import { autobanOnJoin } from "./src/events/autoban";
import {
	displayName,
	goodbyeOnLeave,
	welcomeOnJoin,
} from "./src/events/welcome";
import {
	applyAutodelete,
	cancelAutodeleteOnPin,
} from "./src/events/autodelete";
import { rankingMessageReactionAdd } from "./src/events/quickrankReactions";
import { unknownCommandHandler } from "./src/events/customCommands";
import { logError } from "./src/events/errorChannel";
// last: registers the old names after every command they point to
import "./src/commands/removed";

export function shouldIgnore(user: Discord.User): boolean {
	return user.bot && !globalConfig.testing?.users?.includes(user.id);
}

client.on("warn", (w) => log.warn("discord.js warning", { warning: w }));

client.on("ready", () => {
	log.info("Ready");
	markServerStart();
	perr(updateActivity(), "activity update");

	perr(SlashCommandManager.start(), "slash command manager");

	if (isFirstProcess()) {
		startErrorReportRetention();
		startGameRetention();
		startGuildDeletionSweep(guildDeletionDeps);
	}
});

setInterval(() => perr(updateActivity(), "activity update"), 30 * 60 * 1000); // update every 30 min

// Feature-usage counters (src/usage.ts): each shard writes its own rows.
startUsage(processId());
// Product and growth numbers from the database (src/stats.ts), exported with the metrics.
startStats({
	process: processId(),
	first: isFirstProcess(),
	guildCount: () => guildState.size,
});
// Prometheus metrics (src/metrics.ts): with INTERPUNCT_METRICS_PORT set, shard N serves
// /metrics on 127.0.0.1:(port + N).
setLogShard(processId());
metrics.startMetrics(processId());
// systemd stops the service with SIGTERM to every process in it (KillMode=control-group),
// so each shard gets it directly. Write the counters gathered since the last flush, then
// exit (the default SIGTERM action would exit at once).
let shuttingDown = false;
for (const signal of ["SIGTERM", "SIGINT"] as const) {
	process.on(signal, () => {
		if (shuttingDown) return;
		shuttingDown = true;
		stopTimedEvents(); // claim no more timed events; pending ones stay in the database
		log.info(`${signal}: writing usage counters, then exiting`);
		// systemd's TimeoutStopSec is 30 s; don't hang on a stuck database
		setTimeout(() => process.exit(0), 10_000).unref();
		flushUsage()
			.catch((e) => log.error("usage flush failed", { err: e }))
			.finally(() => process.exit(0));
	});
}

/** A member joined (raw GUILD_MEMBER_ADD): name-screening autoban, then the welcome message. */
async function guildMemberAdd(member: d.GatewayGuildMemberAddDispatchData) {
	const guildId = member.guild_id;
	const userId = member.user.id;
	const name = displayName(member);
	const db = new Database(guildId);
	await autobanOnJoin(member, db, guildId, userId, name);
	await welcomeOnJoin(db, guildId, userId, name);
}

core.on(d.GatewayDispatchEvents.GuildMemberAdd, ({ data }) => {
	perr(guildMemberAdd(data), "member joined");
});

function tsAssert<V>(a: any): a is V {
	return !!a || true;
}

core.on(d.GatewayDispatchEvents.GuildMemberRemove, ({ data }) => {
	perr(goodbyeOnLeave(data), "member left.");
});

// async function spaceChannelIfNecessary(channel: Discord.GuildChannel) {
// 	if (!channel.guild) return; // ???
// 	const db = new Database(channel.guild.id);
// 	if (await db.getAutospaceChannels()) {
// 		if (doesChannelRequireSpacing(channel, "-")) {
// 			await spaceChannel(
// 				channel,
// 				"-",
// 				`automatically spaced. \`${await db.getPrefix()}space channels disable\` to stop`,
// 			);
// 		}
// 	}
// }
//
// client.on("channelCreate", (newC: Discord.GuildChannel) =>
// 	perr(spaceChannelIfNecessary(newC), "space channel on create"),
// );
// client.on(
// 	"channelUpdate",
// 	(_oldC: Discord.GuildChannel, newC: Discord.GuildChannel) =>
// 		perr(spaceChannelIfNecessary(newC), "space channel on update"),
// );

function countTextCommand(
	kind: InvocationKind,
	name: string,
	guildId: string | undefined,
): void {
	countInvocation(kind, name, guildId);
	// a prefix command in a guild is only seen with the Message Content intent
	// (mentions of the bot and DMs come with content anyway)
	if (guildId && (kind === "prefix_default" || kind === "prefix_custom")) {
		countEvent("message_content", "text_command", guildId);
	}
}

async function onMessage(msg: Discord.Message | Discord.PartialMessage) {
	if (msg.partial) {
		// partial is not supported
		log.warn("partial message in a message event");
		await msg.fetch();
		if (!tsAssert<Discord.Message>(msg)) return;
	}
	if (!msg.author) {
		return logError(
			new Error(
				"MESSAGE DOES NOT HAVE AUTHOR. This should never happen.",
			),
		);
	}

	// bots never get messages from group DMs, the one channel type that isn't sendable
	if (!msg.channel.isSendable()) return;

	const message_like = {
		channel: msg.channel,
		guild: msg.guild,
		member: msg.member,
		author: msg.author,
		client: msg.client,
		content: msg.content,
		delete: async () => {
			await new Promise((r) => setTimeout(r, 10));
			await msg.delete();
		},
	};

	const info = new Info(message_like, {
		startTime: new Date().getTime(),
		infoPerSecond: -1,
		raw_message: msg,
	});

	if (info.db && info.guild && info.raw_message) {
		await ticketMessage(msg, info.db);

		// autodelete runs on the raw event (applyAutodelete, below), not here
	}

	if (shouldIgnore(msg.author)) {
		return;
	}

	try {
		await sendPinBottom(info, info.message.channel.id);
	} catch (e) {}

	// await newInfo.setup(knex)

	let commandText: string | undefined;
	let kind: InvocationKind = "prefix_default";
	{
		const lcCutContent = msg.content.toLowerCase();

		const guildPrefix = info.db ? await info.db.getPrefix() : "";
		// Info's constructor loads the prefix asynchronously; set it here so replies
		// never show the "@inter·punct " placeholder (a race, mostly seen on Postgres)
		if (info.db) info.prefix = guildPrefix;
		const allPrefixes = [
			"<@" + client.user!.id + ">",
			"<@!" + client.user!.id + ">",
			...(!info.db ? ["ip!"] : ""),
			guildPrefix,
		];
		const matchingPrefix = allPrefixes.find((prefix) =>
			lcCutContent.startsWith(prefix),
		);
		if (matchingPrefix != null) {
			commandText = msg.content.substr(matchingPrefix.length).trim();
			kind = !msg.guild
				? "dm"
				: matchingPrefix.startsWith("<@")
					? "mention"
					: matchingPrefix === "ip!"
						? "prefix_default"
						: "prefix_custom";
		}
	}

	if (commandText) {
		const lcCutContent = commandText.toLowerCase();
		const guildId = msg.guild?.id;

		const allCommands = [
			...Object.keys(nr.globalCommandNS),
			...framework.textCommandNames(),
		]
			.sort()
			.reverse(); // so "ip!a b" comes before "ip!a"
		const matchingCommand = allCommands.find((cmd) =>
			lcCutContent.startsWith(cmd),
		);

		if (
			matchingCommand != null &&
			(commandText.substr(matchingCommand.length).trim() !==
				commandText.substr(matchingCommand.length) ||
				!commandText.substr(matchingCommand.length))
		) {
			logCommand(
				msg.guild?.id,
				msg.channel.id,
				msg.author.id,
				matchingCommand,
			);
			// the framework's commands first (src/bot/framework), then the old router's
			const fwCommand = framework.textCommand(matchingCommand);
			const matchingCommandData = nr.globalCommandNS[matchingCommand];
			const matchingCommandArgs = commandText
				.substr(matchingCommand.length)
				.trim();
			// counted under the command's own name, so aliases (rw → randomword) add up
			const name = fwCommand?.name ?? matchingCommandData.command;
			countTextCommand(kind, name, guildId);
			(fwCommand
				? framework.runText(
						fwCommand,
						matchingCommandArgs,
						textMessageOf(msg),
						info.prefix,
					)
				: matchingCommandData.handler(matchingCommandArgs, info)
			)
				.then((result) => countResult(kind, name, result, guildId))
				.catch((e) => log.error("command handler failed", { err: e }));
		} else {
			logCommand(msg.guild?.id, msg.channel.id, msg.author.id, "unknown");
			ilt(unknownCommandHandler(commandText, info), "command handler")
				.then((result) => {
					if (result.error) nr.reportError(result.error, info);
					// counted once it is known which of these it was (never the name typed)
					const name = result.result ?? "unknown";
					countTextCommand(kind, name, guildId);
					countResult(
						kind,
						name,
						result.error ? "error" : "ok",
						guildId,
					);
				})
				.catch((e) => log.error("command handler failed", { err: e }));
		}
	}
}

core.on(d.GatewayDispatchEvents.MessageCreate, ({ data: msg }) => {
	if (!msg.guild_id) return;
	applyAutodelete(msg).catch((e) =>
		reportError(msg.guild_id ?? "0", "MessageCreate", e, {
			channel_id: msg.channel_id,
			message_id: msg.id,
		}),
	);
});

core.on(d.GatewayDispatchEvents.MessageCreate, ({ data: msg }) => {
	cancelAutodeleteOnPin(msg);
});

client.on("disconnect", () => {
	log.warn("Bot disconnected!");
});

let handlingCount = 0;
// maybe don't try to limit the max concurrent things
// without putting a timeout limit on how long stuff
// can run for. if anything gets stuck (ie 'await
// new Promise(r => {})'), it will refuse to accept
// any more messages
client.on("messageCreate", (msg) => {
	if (handlingCount > Infinity)
		return log.warn("Handling too many messages, skipping one.");
	perr(
		(async () => {
			// const myid = msgid++;
			handlingCount++;
			// console.log(myid + " start (handling " + handlingCount + ")");
			try {
				await onMessage(msg);
			} catch (e) {
				reportError(msg.guildId ?? "0", "MessageCreate", e, {
					channel_id: msg.channelId,
					message_id: msg.id,
				});
			}
			handlingCount--;
			// console.log(myid + " done (handling " + handlingCount + ")");
		})(),
		"on message",
	);
});

async function onReactionAdd(
	reaction: Discord.MessageReaction,
	user: Discord.User | Discord.PartialUser,
) {
	// defer would be really nice here, ignoreReactionsFrom[...] = ...; defer delete ignoreReactionsFrom[...]

	const msg = reaction.message;
	if (!msg.guild) return;

	const db = new Database(msg.guild.id);
	if (await ticketMessageReactionAdd(reaction, user, db)) return;
	if (await rankingMessageReactionAdd(reaction, user, db)) return;
}

client.on("messageReactionAdd", (reaction, user) => {
	if (user.bot) return;
	perr(
		(async () => {
			//console.log("Got reaction: {}, {}", reaction, user);
			const freaction = await reaction.fetch();
			await onReactionAdd(freaction, user);
		})(),
		"handle reactions",
	);
});

// Data of a server the bot was removed from is deleted after a delay and a check with
// Discord (src/guildDeletion.ts). These are how that module asks Discord.
const guildDeletionDeps: GuildDeletionDeps = {
	inCache: (id) => client.guilds.cache.has(id),
	isBotInGuild: async (id) => {
		try {
			await client.rest.get(Routes.guild(id));
			return true;
		} catch (e) {
			const code = discordErrorCode(e);
			// 50001 Missing Access: not a member; 10004 Unknown Guild: deleted
			if (code === 50001 || code === 10004) return false;
			throw e;
		}
	},
};

// joins and removals from our own guild state (src/transport/guilds.ts), not discord.js's
// guildCreate/guildDelete: the GUILD_CREATEs after READY and outages are neither
guildState.events = {
	joined(guildId, memberCount) {
		log.info("[guild] joined", { guild: guildId, members: memberCount });
		cancelGuildDeletion(guildId).catch((e) =>
			log.error("[guild] could not cancel data deletion", {
				guild: guildId,
				err: e,
			}),
		);
	},
	left(guildId) {
		log.info("[guild] left, data deletion scheduled", { guild: guildId });
		scheduleGuildDeletion(guildDeletionDeps, guildId).catch((e) =>
			log.error("[guild] could not schedule data deletion", {
				guild: guildId,
				err: e,
			}),
		);
	},
};

process.on("unhandledRejection", (reason: any, p) => {
	metrics.unhandledRejection();
	log.error("unhandled rejection", { err: reason });
	// process.exit(1);
	// console.log(p);
	// console.log(reason);
	// reason.errorCode = "Unhandled Rejection; No Error Code";
	// ignorePromise(logError(reason)); // no error code
});
