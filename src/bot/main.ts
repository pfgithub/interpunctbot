import * as d from "discord-api-types/v10";

import { core, docsGenMode, gateway, guildState } from "./connection";
// messages and reactions (src/dispatcher.ts)
import "../dispatcher";
import Database from "../Database";

import * as SlashCommandManager from "../SlashCommandManager";
import { syncAppEmojis } from "../appEmojis";
import { framework, sensitivePictures } from "./framework/runtime";
import { stopTimedEvents } from "../lib/TimedEventsAt2";
import {
	discordErrorCode,
	reportError,
	startErrorReportRetention,
} from "../lib/report_error";
import { startGameRetention } from "../retention";
import { startStats } from "../stats";
import {
	cancelGuildDeletion,
	type GuildDeletionDeps,
	guildReconciler,
	scheduleGuildDeletion,
	startGuildDeletionSweep,
} from "../guildDeletion";
import { globalConfig } from "../config";
import { flushUsage, startUsage } from "../usage";
import { log, setLogShard } from "../log";
import * as metrics from "../metrics";
import { isFirstProcess, processId } from "../transport/edge-client";
import { markServerStart, perr } from "../lib/errors";
import { updateActivity } from "../events/activity";
import {
	applyAutodelete,
	cancelAutodeleteOnPin,
} from "./features/autodelete/handler";

// --gen-docs [dir]: write the website's pages (default dir: website) and exit. The docs
// pages are registered by now (importing the framework's runtime does it).
if (docsGenMode) {
	log.info("Generating docs now");
	const arg = process.argv[process.argv.indexOf("--gen-docs") + 1];
	const out = arg && !arg.startsWith("-") ? arg : "website";
	import("../docs/sitegen")
		.then((m) => m.generateSite(out))
		.then(() => process.exit(0))
		.catch((e: unknown) => {
			log.error("docs generation failed", { err: e });
			process.exit(1);
		});
}

gateway.on("ready", () => {
	log.info("Ready");
	markServerStart();
	perr(updateActivity(), "activity update");

	perr(SlashCommandManager.start(), "slash command manager");
	// the bot's own emojis (src/appEmojis.ts); tests run without them
	const app = guildState.applicationId;
	if (app && process.env.NODE_ENV !== "test")
		perr(
			syncAppEmojis(core.rest, app, isFirstProcess()),
			"application emojis",
		);

	if (isFirstProcess()) {
		startErrorReportRetention();
		startGameRetention();
		startGuildDeletionSweep(guildDeletionDeps);
	}
});

setInterval(() => perr(updateActivity(), "activity update"), 30 * 60 * 1000); // update every 30 min

// Feature-usage counters (src/usage.ts): each bot process writes its own rows.
startUsage(processId());
// Product and growth numbers from the database (src/stats.ts), exported with the metrics.
startStats({
	process: processId(),
	first: isFirstProcess(),
	guildCount: () => guildState.size,
});
// Prometheus metrics (src/metrics.ts): with INTERPUNCT_METRICS_PORT set, bot process N
// serves /metrics on 127.0.0.1:(port + N).
setLogShard(processId());
metrics.startMetrics(processId());
// systemd stops the service with SIGTERM to every process in it (KillMode=control-group),
// so each bot process gets it directly. Write the counters gathered since the last flush, then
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
			.catch((e: unknown) => log.error("usage flush failed", { err: e }))
			.finally(() => process.exit(0));
	});
}

core.on(d.GatewayDispatchEvents.GuildMemberAdd, ({ data }) => {
	// the features' member hooks: autoban's ban, then the welcome message
	perr(framework.memberAdded(data), "member joined");
});

core.on(d.GatewayDispatchEvents.GuildMemberRemove, ({ data }) => {
	perr(framework.memberRemoved(data), "member left.");
});

core.on(d.GatewayDispatchEvents.MessageCreate, ({ data: msg }) => {
	if (!msg.guild_id) return;
	applyAutodelete(msg, {
		guilds: guildState,
		crosspost: async (channelId, messageId) => {
			await core.api.channels.crosspostMessage(channelId, messageId);
		},
	}).catch((e: unknown) =>
		reportError(msg.guild_id ?? "0", "MessageCreate", e, {
			channel_id: msg.channel_id,
			message_id: msg.id,
		}),
	);
});

core.on(d.GatewayDispatchEvents.MessageCreate, ({ data: msg }) => {
	cancelAutodeleteOnPin(msg);
});

// the bot's messages whose pictures Discord marks as sensitive after they're sent
core.on(d.GatewayDispatchEvents.MessageUpdate, ({ data }) => {
	perr(sensitivePictures.updated(data), "sensitive picture check");
});

// Data of a server the bot was removed from is deleted after a delay and a check with
// Discord (src/guildDeletion.ts). These are how that module asks Discord.
const guildDeletionDeps: GuildDeletionDeps = {
	inCache: (id) => guildState.has(id),
	isBotInGuild: async (id) => {
		try {
			await core.rest.get(d.Routes.guild(id));
			return true;
		} catch (e) {
			const code = discordErrorCode(e);
			// 50001 Missing Access: not a member; 10004 Unknown Guild: deleted
			if (code === 50001 || code === 10004) return false;
			throw e;
		}
	},
};

// joins and removals from our own guild state (src/transport/guilds.ts), not every
// GUILD_CREATE/GUILD_DELETE: those after READY and around outages are neither
guildState.events = {
	joined(guildId, memberCount) {
		log.info("[guild] joined", { guild: guildId, members: memberCount });
		// settings cached before a removal may have been deleted since (by any process); and
		// again once the cancel is done, which waits for a deletion process 0 is committing:
		// a handler may have read the row before that commit
		Database.forget(guildId);
		cancelGuildDeletion(guildId)
			.catch((e: unknown) =>
				log.error("[guild] could not cancel data deletion", {
					guild: guildId,
					err: e,
				}),
			)
			.finally(() => Database.forget(guildId));
	},
	left(guildId) {
		Database.forget(guildId);
		scheduleGuildDeletion(guildDeletionDeps, guildId).catch((e: unknown) =>
			log.error("[guild] could not schedule data deletion", {
				guild: guildId,
				err: e,
			}),
		);
	},
};

// Servers removed while this process wasn't connected (no GUILD_DELETE, not in READY): each
// shard, after its first READY, reconciles the servers with stored data on it
// (src/guildDeletion.ts). shardReady comes after the shard's READY, which GuildState has
// applied by then.
const reconcile = guildReconciler({
	deps: guildDeletionDeps,
	mode: globalConfig.reconcileRemovedGuilds,
	shardCount: () => gateway.shardCount,
	present: (id) => guildState.has(id),
});
gateway.on("shardReady", reconcile);

process.on("unhandledRejection", (reason: unknown) => {
	metrics.unhandledRejection();
	log.error("unhandled rejection", { err: reason });
});
