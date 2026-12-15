// The bot process, built once at startup: createBot() makes every long-lived piece (the
// connection, guild state, timed events, collectors, the framework) and wires them to each
// other; startBot() connects it and starts its jobs. Nothing here runs on import.

import * as d from "discord-api-types/v10";
import { promises as fs } from "fs";

import {
	connectGateway,
	createConnection,
	type Connection,
} from "./connection";
import { listenForMessages } from "./dispatcher";
import {
	listenForInteractions,
	slashCommandList,
	syncSlashCommands,
	type SlashCommandList,
} from "./slash-command-manager";
import { createFramework, registerDocs } from "./framework/runtime";
import { createCollectors } from "./framework/collectors";
import type { Collectors } from "./framework/events";
import type { Framework } from "./framework/framework";
import type { SensitivePictures } from "./framework/sensitive";
import type { Feature } from "./framework/feature";
import { featureList } from "./features";
import { reportRestart } from "./features/debug/restart";
import {
	applyAutodelete,
	cancelAutodeleteOnPin,
} from "./features/autodelete/handler";
import { updateActivity } from "./events/activity";
import GuildRow from "../db/guild-row";
import {
	cancelGuildDeletion,
	type GuildDeletionDeps,
	guildReconciler,
	scheduleGuildDeletion,
	startGuildDeletionSweep,
} from "../db/guild-deletion";
import { TimedEvents } from "../jobs/timed-events";
import { runTimedEvent } from "../jobs/run-timed-event";
import { startGameRetention } from "../jobs/retention";
import { setRegisteredSlashCommands } from "../docs/slashforms";
import {
	discordErrorCode,
	reportError,
	startErrorReportRetention,
} from "../observability/report-error";
import { startStats } from "../observability/db-stats";
import { initProcessStats } from "../observability/process-stats";
import { flushUsage, startUsage } from "../observability/usage";
import { log, setLogShard } from "../observability/log";
import * as metrics from "../observability/metrics";
import { globalConfig } from "../config";
import { statePath } from "../paths";
import { isFirstProcess, processId } from "../transport/edge-client";
import { markServerStart, perr } from "../lib/errors";

export type Bot = Connection & {
	collectors: Collectors;
	timedEvents: TimedEvents;
	framework: Framework;
	sensitivePictures: SensitivePictures;
	/** What the bot registers with Discord. */
	slashCommands: SlashCommandList;
};

/**
 * Build the bot: nothing connects or starts until startBot. `extendFeatures` adds to or
 * changes the feature list (the tests' and the demo's extra features, src/bot/main.ts).
 */
export function createBot(
	opts: { extendFeatures?: (features: Feature[]) => Feature[] } = {},
): Bot {
	const connection = createConnection();
	const { core, guildState } = connection;
	const collectors = createCollectors(guildState);
	const timedEvents = new TimedEvents((event, due) =>
		runTimedEvent(event, due, {
			rest: core.rest,
			feature: (guildId, kind, data, at) =>
				framework.runTimedEvent(guildId, kind, data, at),
		}),
	);
	const { framework, sensitivePictures } = createFramework({
		core,
		guildState,
		collectors,
		timedEvents,
		features: (opts.extendFeatures ?? ((f) => f))(featureList({ core })),
	});
	// the help pages and slash forms first: the slash command descriptions use them
	registerDocs(framework);
	const slashCommands = slashCommandList(framework);
	setRegisteredSlashCommands(slashCommands);
	return {
		...connection,
		collectors,
		timedEvents,
		framework,
		sensitivePictures,
		slashCommands,
	};
}

/** Connect the bot, answer its events and start its jobs. */
export function startBot(bot: Bot): void {
	const { core, gateway, guildState, framework, timedEvents } = bot;
	log.info("Starting inter·punct bot");
	connectGateway(gateway);
	listenForMessages(bot);
	listenForInteractions(bot);

	// Data of a server the bot was removed from is deleted after a delay and a check with
	// Discord (src/db/guild-deletion.ts). These are how that module asks Discord.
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

	gateway.on("ready", () => {
		reportRestart(
			statePath(".restarting"),
			async (channel, message, content) => {
				await core.api.channels.editMessage(channel, message, {
					content,
				});
			},
			Date.now(),
		).catch((e: unknown) =>
			log.warn("could not report the restart", { err: e }),
		);

		// one scheduler for the whole timed_events table (the events are REST calls, any process can run them)
		timedEvents.start({ scheduler: isFirstProcess() });
	});

	gateway.on("ready", () => {
		log.info("Ready");
		markServerStart();
		perr(updateActivity(bot), "activity update");

		perr(
			syncSlashCommands(bot, bot.slashCommands),
			"slash command manager",
		);

		if (isFirstProcess()) {
			startErrorReportRetention();
			startGameRetention();
			startGuildDeletionSweep(guildDeletionDeps);
		}
	});

	setInterval(
		() => perr(updateActivity(bot), "activity update"),
		30 * 60 * 1000,
	); // update every 30 min

	// ip!stats across bot processes behind the edge (the launcher asks every process)
	initProcessStats(() => ({
		ids: [...gateway.shardIds],
		guilds: guildState.size,
		users: guildState.totalMemberCount(),
	}));
	// Feature-usage counters (src/observability/usage.ts): each bot process writes its own rows.
	startUsage(processId());
	// Product and growth numbers from the database (src/observability/db-stats.ts), exported with the metrics.
	startStats({
		process: processId(),
		first: isFirstProcess(),
		guildCount: () => guildState.size,
	});
	// Prometheus metrics (src/observability/metrics.ts): with INTERPUNCT_METRICS_PORT set, bot process N
	// serves /metrics on 127.0.0.1:(port + N).
	setLogShard(processId());
	metrics.startMetrics(processId());
	if (process.env.INTERPUNCT_HEARTBEAT) startHeartbeat(bot);

	// systemd stops the service with SIGTERM to every process in it (KillMode=control-group),
	// so each bot process gets it directly. Write the counters gathered since the last flush, then
	// exit (the default SIGTERM action would exit at once).
	let shuttingDown = false;
	for (const signal of ["SIGTERM", "SIGINT"] as const) {
		process.on(signal, () => {
			if (shuttingDown) return;
			shuttingDown = true;
			timedEvents.stop(); // claim no more timed events; pending ones stay in the database
			log.info(`${signal}: writing usage counters, then exiting`);
			// systemd's TimeoutStopSec is 30 s; don't hang on a stuck database
			setTimeout(() => process.exit(0), 10_000).unref();
			flushUsage()
				.catch((e: unknown) =>
					log.error("usage flush failed", { err: e }),
				)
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
			timedEvents,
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
		cancelAutodeleteOnPin(msg, timedEvents);
	});

	// the bot's messages whose pictures Discord marks as sensitive after they're sent
	core.on(d.GatewayDispatchEvents.MessageUpdate, ({ data }) => {
		perr(bot.sensitivePictures.updated(data), "sensitive picture check");
	});

	// joins and removals from our own guild state (src/transport/guilds.ts), not every
	// GUILD_CREATE/GUILD_DELETE: those after READY and around outages are neither
	guildState.events = {
		joined(guildId, memberCount) {
			log.info("[guild] joined", {
				guild: guildId,
				members: memberCount,
			});
			// settings cached before a removal may have been deleted since (by any process); and
			// again once the cancel is done, which waits for a deletion process 0 is committing:
			// a handler may have read the row before that commit
			GuildRow.forget(guildId);
			cancelGuildDeletion(guildId)
				.catch((e: unknown) =>
					log.error("[guild] could not cancel data deletion", {
						guild: guildId,
						err: e,
					}),
				)
				.finally(() => GuildRow.forget(guildId));
		},
		left(guildId) {
			GuildRow.forget(guildId);
			scheduleGuildDeletion(guildDeletionDeps, guildId).catch(
				(e: unknown) =>
					log.error("[guild] could not schedule data deletion", {
						guild: guildId,
						err: e,
					}),
			);
		},
	};

	// Servers removed while this process wasn't connected (no GUILD_DELETE, not in READY): each
	// shard, after its first READY, reconciles the servers with stored data on it
	// (src/db/guild-deletion.ts). shardReady comes after the shard's READY, which GuildState has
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
}

/**
 * Liveness for the host's uptime check (NixOS module, INTERPUNCT_HEARTBEAT=1): every 30 s,
 * touch $STATE/heartbeat/shard-<id> for each of this process's shards whose gateway
 * connection is ready, and write the total shard count to $STATE/heartbeat/shard-count.
 * A systemd timer pings the external monitor only if every shard's file is fresh.
 */
function startHeartbeat({ gateway }: Pick<Bot, "gateway">): void {
	const beat = () => {
		const ready = gateway.readyShards();
		if (!ready.length) return;
		const now = String(Date.now());
		fs.mkdir(statePath("heartbeat"), { recursive: true })
			.then(() =>
				Promise.all([
					...ready.map((id) =>
						fs.writeFile(
							statePath("heartbeat", "shard-" + id),
							now,
							"utf-8",
						),
					),
					fs.writeFile(
						statePath("heartbeat", "shard-count"),
						String(gateway.shardCount),
						"utf-8",
					),
				]),
			)
			.catch((e: unknown) =>
				log.warn("heartbeat write failed", { err: e }),
			);
	};
	gateway.on("ready", beat);
	setInterval(beat, 30_000).unref();
}
