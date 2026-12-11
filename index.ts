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
// messages and reactions (src/dispatcher.ts); it loads the ticket commands at this point
import "./src/dispatcher";
import Database from "./src/Database";

import * as SlashCommandManager from "./src/SlashCommandManager";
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
import { flushUsage, startUsage } from "./src/usage";
import { log, setLogShard } from "./src/log";
import * as metrics from "./src/metrics";
import { isFirstProcess, processId } from "./src/transport/edge-client";
import { markServerStart, perr } from "./src/lib/errors";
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
} from "./src/bot/features/autodelete/handler";
// last: registers the old names after every command they point to
import "./src/commands/removed";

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

core.on(d.GatewayDispatchEvents.MessageCreate, ({ data: msg }) => {
	if (!msg.guild_id) return;
	applyAutodelete(msg, {
		guilds: guildState,
		crosspost: async (channelId, messageId) => {
			await core.api.channels.crosspostMessage(channelId, messageId);
		},
	}).catch((e) =>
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
