// The bot process, built once at startup: createBot() makes every long-lived piece (the
// connection, guild state, timed events, collectors, the framework) and wires them to each
// other; startBot() connects it and starts its jobs. Nothing here runs on import.

import type { GuildId } from "../lib/snowflake";
import * as d from "discord-api-types/v10";
import { promises as fs } from "fs";

import {
	connectGateway,
	createConnection,
	type Connection,
} from "./connection";
import { listenForMessages } from "./dispatcher";
import { listenForInteractions } from "./interactions/listen";
import { slashCommandList, type SlashCommandList } from "./slash-commands";
import { syncSlashCommands } from "./slash-sync";
import { createFramework } from "./framework/runtime";
import type { DocsRegistry } from "../docs/registry";
import { createCollectors, type Collectors } from "./framework/events";
import type { Framework } from "./framework/framework";
import type { SensitivePictures } from "./framework/sensitive";
import type { Feature } from "./framework/feature";
import { featureList } from "./features/list";
import { guildSettings } from "./features/settings/storage";
import { countAbandoned } from "./features/games";
import { reportRestart, restartMarkerPath } from "./features/debug/restart";
import { updateActivity } from "./activity";
import GuildRow from "../db/guild-row";
import { createGuildDeletions } from "../db/guild-deletion";
import { TimedEvents } from "../jobs/timed-events";
import { runEventContent } from "../jobs/run-timed-event";
import { startRetention } from "../jobs/retention";
import { discordErrorCode } from "../lib/discord-errors";
import { startStats } from "../observability/db-stats";
import { ProcessStats } from "../observability/stats-ipc";
import { UsageCounts } from "../observability/command-usage";
import { logger } from "../observability/log";
import * as metrics from "../observability/bot-metrics";
import { globalConfig, loadConfig } from "../config";
import { statePath } from "../paths";
import { botProcess, isFirstProcess } from "../transport/bot-process";
import { runInBackground } from "../observability/background";
import { ReadyTime } from "./ready-time";
import { env } from "../env";
import { logUnhandledRejections, onShutdown } from "../lib/shutdown";
import { testEvent } from "../observability/test-events";

const log = logger("bot");
const guildLog = logger("guilds");

export type Bot = Connection & {
	collectors: Collectors;
	timedEvents: TimedEvents;
	framework: Framework;
	/** the help pages and the commands they describe */
	docs: DocsRegistry;
	/** when the gateway was last ready */
	readyTime: ReadyTime;
	sensitivePictures: SensitivePictures;
	/** What the bot registers with Discord. */
	slashCommands: SlashCommandList;
	/** this process's feature-usage counters (src/observability/command-usage.ts) */
	usage: UsageCounts;
	/** ip!stats across the bot processes (src/observability/stats-ipc.ts) */
	processStats: ProcessStats;
};

/**
 * Build the bot: nothing connects or starts until startBot. `extendFeatures` adds to or
 * changes the feature list (the tests' and the demo's extra features, src/bot/main.ts).
 */
export function createBot(
	opts: { extendFeatures?: (features: Feature[]) => Feature[] } = {},
): Bot {
	// the settings file now: a broken one stops the bot before it connects
	loadConfig();
	const connection = createConnection();
	const { rest, guildState } = connection;
	const collectors = createCollectors(guildState);
	const readyTime = new ReadyTime();
	const usage = new UsageCounts(botProcess().index);
	const { gateway } = connection;
	const processStats = new ProcessStats(() => ({
		shardIds: [...gateway.shardIds],
		guilds: guildState.size,
		users: guildState.totalMemberCount(),
	}));
	const timedEvents = new TimedEvents((event, due) =>
		runEventContent(event, due, {
			rest,
			feature: (guildId, kind, data, at) =>
				framework.runTimedEvent(guildId, kind, data, at),
		}),
	);
	const { framework, docs, sensitivePictures } = createFramework({
		rest,
		guildState,
		collectors,
		timedEvents,
		usage,
		settings: guildSettings,
		features: (opts.extendFeatures ?? ((f) => f))(
			featureList({
				...connection,
				readyTime,
				processStats,
				timedEvents,
				usage,
			}),
		),
	});
	const slashCommands = slashCommandList(framework, docs);
	return {
		...connection,
		collectors,
		timedEvents,
		framework,
		docs,
		readyTime,
		sensitivePictures,
		slashCommands,
		usage,
		processStats,
	};
}

/** Connect the bot, answer its events and start its jobs. */
export function startBot(bot: Bot): void {
	log.info("starting");
	connectGateway(bot.gateway);
	listenForMessages(bot);
	listenForInteractions(bot);
	const guildDeletions = botGuildDeletions(bot);
	const jobs = onReady(bot, guildDeletions);
	const stats = startObservability(bot);
	stopOnShutdown(bot, {
		stop() {
			jobs.stop();
			stats.stop();
		},
	});
	listenForMembersAndEdits(bot);
	followGuilds(bot, guildDeletions);
	logUnhandledRejections(() => metrics.unhandledRejection());
}

type GuildDeletions = ReturnType<typeof createGuildDeletions>;

/**
 * Data of a server the bot was removed from is deleted after a delay and a check with
 * Discord (src/db/guild-deletion.ts), given how to ask Discord.
 */
function botGuildDeletions({ rest, guildState }: Bot): GuildDeletions {
	return createGuildDeletions({
		// a server id stored in the database (src/db takes them as strings)
		inCache: (id) => guildState.has(id as GuildId),
		isBotInGuild: async (id) => {
			try {
				await rest.call("GET /guilds/:guild", {
					params: { guild: id },
				});
				return true;
			} catch (e) {
				const code = discordErrorCode(e);
				// 50001 Missing Access: not a member; 10004 Unknown Guild: deleted
				if (
					code === d.RESTJSONErrorCodes.MissingAccess ||
					code === d.RESTJSONErrorCodes.UnknownGuild
				)
					return false;
				throw e;
			}
		},
	});
}

/**
 * What each gateway ready starts: the restart report, the timed events, the activity and the
 * slash command sync, and (in the first process, once) the retention jobs and the deletion
 * sweep. Returns what stops the jobs it started.
 */
function onReady(bot: Bot, guildDeletions: GuildDeletions): { stop(): void } {
	const { rest, gateway, timedEvents } = bot;
	/** The retention jobs, in the first process once it is ready (src/jobs/retention.ts). */
	let retention: { stop(): void } | undefined;
	gateway.on("ready", () => {
		reportRestart(
			restartMarkerPath(),
			async (channel, message, content) => {
				await rest.call("PATCH /channels/:channel/messages/:message", {
					params: { channel, message },
					body: { content },
				});
			},
			Date.now(),
		).catch((e: unknown) =>
			log.warn("reporting the restart failed", { err: e }),
		);

		// one scheduler for the whole timed_events table (the events are REST calls, any process can run them)
		if (isFirstProcess()) timedEvents.startScheduler();

		log.info("ready");
		testEvent({ event: "ready" });
		bot.readyTime.mark();
		runInBackground(updateActivity(bot), "activity update");

		runInBackground(
			syncSlashCommands(bot, bot.slashCommands),
			"slash command sync",
		);

		// on the first ready only: the gateway is ready again after each reconnect
		if (isFirstProcess() && !retention) {
			retention = startRetention(countAbandoned);
			guildDeletions.startSweep();
		}
	});
	return {
		stop() {
			timedEvents.stop();
			retention?.stop();
		},
	};
}

/** How often the bot's status and the listings' server counts are updated. */
const ACTIVITY_EVERY_MS = 30 * 60 * 1000;
/** How often the heartbeat files are touched. */
const HEARTBEAT_EVERY_MS = 30_000;

/** The activity, the counters, the stats, the metrics and the heartbeat; stops the timers and the stats. */
function startObservability(bot: Bot): { stop(): void } {
	const { gateway, guildState, framework } = bot;
	const activity = setInterval(
		() => runInBackground(updateActivity(bot), "activity update"),
		ACTIVITY_EVERY_MS,
	).unref();

	// ip!stats across bot processes behind the edge (the launcher asks every process)
	bot.processStats.listen();
	// Feature-usage counters (src/observability/command-usage.ts): each bot process writes its own rows.
	bot.usage.start();
	// Product and growth numbers from the database (src/observability/db-stats.ts), exported with the metrics.
	const stats = startStats({
		processIndex: botProcess().index,
		readsDatabase: isFirstProcess(),
		guildCount: () => guildState.size,
		setupCounts: framework.registry.setupCounts,
	});
	// Prometheus metrics (src/observability/bot-metrics.ts): with INTERPUNCT_METRICS_PORT set, bot process N
	// serves /metrics on 127.0.0.1:(port + N).
	metrics.startMetrics({ processIndex: botProcess().index, gateway });
	const heartbeat = env.heartbeat ? startHeartbeat(bot) : undefined;
	return {
		stop() {
			clearInterval(activity);
			clearInterval(heartbeat);
			stats.stop();
		},
	};
}

// systemd stops the service with SIGTERM to every process in it (KillMode=control-group),
// so each bot process gets it directly. Claim no more timed events (pending ones stay in
// the database) and write the counters gathered since the last flush; at most 10 s, so a
// stuck database doesn't hold the stop.
function stopOnShutdown(bot: Bot, jobs: { stop(): void }): void {
	onShutdown(
		"bot",
		async (signal) => {
			jobs.stop();
			log.info("saving the usage counters before exiting", { signal });
			bot.usage.stop();
			await bot.usage.flush();
		},
		10_000,
	);
}

/** Members joining and leaving (the features' hooks), and the bot's messages edited by Discord. */
function listenForMembersAndEdits({
	core,
	framework,
	sensitivePictures,
}: Bot): void {
	core.on(d.GatewayDispatchEvents.GuildMemberAdd, ({ data }) => {
		// the features' member hooks: autoban's ban, then the welcome message
		runInBackground(framework.memberAdded(data), "member joined");
	});

	core.on(d.GatewayDispatchEvents.GuildMemberRemove, ({ data }) => {
		runInBackground(framework.memberRemoved(data), "member left");
	});

	// the bot's messages whose pictures Discord marks as sensitive after they're sent
	core.on(d.GatewayDispatchEvents.MessageUpdate, ({ data }) => {
		runInBackground(
			sensitivePictures.updated(data),
			"sensitive picture check",
		);
	});
}

/** Joins and removals: the data deletion scheduled or cancelled, and the startup check. */
function followGuilds(
	{ gateway, guildState }: Bot,
	guildDeletions: GuildDeletions,
): void {
	// joins and removals from our own guild state (src/transport/guilds.ts), not every
	// GUILD_CREATE/GUILD_DELETE: those after READY and around outages are neither
	guildState.listen({
		joined(guildId, memberCount) {
			guildLog.info("joined", {
				guild: guildId,
				members: memberCount,
			});
			testEvent({ event: "guildJoined", guild: guildId });
			// settings cached before a removal may have been deleted since (by any process); and
			// again once the cancel is done, which waits for a deletion process 0 is committing:
			// a handler may have read the row before that commit
			GuildRow.forget(guildId);
			guildDeletions
				.cancel(guildId)
				.catch((e: unknown) =>
					guildLog.error("canceling the data deletion failed", {
						guild: guildId,
						err: e,
					}),
				)
				.finally(() => GuildRow.forget(guildId));
		},
		left(guildId) {
			GuildRow.forget(guildId);
			guildDeletions.schedule(guildId).catch((e: unknown) => {
				guildLog.error("scheduling the data deletion failed", {
					guild: guildId,
					err: e,
				});
			});
		},
	});

	// Servers removed while this process wasn't connected (no GUILD_DELETE, not in READY): each
	// shard, after its first READY, reconciles the servers with stored data on it
	// (src/db/guild-deletion.ts). shardReady comes after the shard's READY, which GuildState has
	// applied by then.
	const reconcile = guildDeletions.reconciler({
		mode: globalConfig.reconcileRemovedGuilds,
		shardCount: () => gateway.getShardCount(),
		// a server id stored in the database (src/db takes them as strings)
		present: (id) => guildState.has(id as GuildId),
	});
	gateway.on("shardReady", reconcile);
}

/**
 * Liveness for the host's uptime check (NixOS module, INTERPUNCT_HEARTBEAT=1): every 30 s,
 * touch $STATE/heartbeat/shard-<id> for each of this process's shards whose gateway
 * connection is ready, and write the total shard count to $STATE/heartbeat/shard-count.
 * A systemd timer pings the external monitor only if every shard's file is fresh.
 */
function startHeartbeat({ gateway }: Pick<Bot, "gateway">): NodeJS.Timeout {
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
						String(gateway.getShardCount()),
						"utf-8",
					),
				]),
			)
			.catch((e: unknown) =>
				log.warn("writing the heartbeat failed", { err: e }),
			);
	};
	gateway.on("ready", beat);
	return setInterval(beat, HEARTBEAT_EVERY_MS).unref();
}
