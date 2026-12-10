import * as Discord from "discord.js";
import { readToken } from "./src/config";
import { promises as fs } from "fs";
import { durationFormat } from "./src/durationFormat";
import { initProcessStats } from "./src/ShardHelper";
import { initializeTimedEvents } from "./src/fancy/lib/TimedEventsAt2";
import { statePath } from "./src/paths";
import { log } from "./src/log";
import * as metrics from "./src/metrics";
import { connectEdgeGateway, edgeRestOptions, edgeSocketDir, isFirstProcess } from "./src/transport/edge-client";
const client = new Discord.Client({
	// With INTERPUNCT_EDGE_SOCKET_DIR, REST goes through the edge (src/edge), which holds
	// the token. Otherwise DISCORD_API_URL lets the test harness point the bot at a fake
	// Discord. The gateway URL is fetched over REST, so this redirects the gateway too.
	...(edgeRestOptions() ?? (process.env.DISCORD_API_URL ? { rest: { api: process.env.DISCORD_API_URL } } : {})),
	// Memory (Phase 2b.3): keep only what features use. Guilds, channels, roles, emojis,
	// members (rank/fun commands resolve members from cache, and member-count stats
	// fetch all of them), users and reactions (tickets read rxn.users.cache) keep
	// discord.js's defaults. Nothing reads presences, voice states, stickers, invites,
	// bans, threads members, scheduled events, stage instances or application commands.
	makeCache: Discord.Options.cacheWithLimits({
		...Discord.Options.DefaultMakeCacheSettings,
		MessageManager: 50, // per channel; default 200
		PresenceManager: 0,
		VoiceStateManager: 0,
		GuildStickerManager: 0,
		GuildInviteManager: 0,
		GuildBanManager: 0,
		GuildScheduledEventManager: 0,
		StageInstanceManager: 0,
		ThreadMemberManager: 0,
		AutoModerationRuleManager: 0,
		ApplicationCommandManager: 0,
	}),
	sweepers: {
		...Discord.Options.DefaultSweeperSettings,
		// messages not touched for an hour; reactions on them still arrive (Partials.Message)
		messages: { interval: 900, lifetime: 3600 },
	},
	// Mentions are off unless a send opts in with users/roles (or, for text an
	// admin with Mention Everyone set, parse). Raw REST sends (client.rest,
	// interaction responses) don't get this default: they set allowed_mentions
	// themselves. See plans/modernization.md, "Security".
	allowedMentions: { parse: [] },
	partials: [
		Discord.Partials.User,
		Discord.Partials.Message, // why? i don't want partial messages? so confused
		Discord.Partials.Channel,
		Discord.Partials.GuildMember,
		Discord.Partials.Reaction,
	],
	intents: [
		"Guilds",
		"GuildMembers", // privileged
		"GuildBans",
		"GuildEmojisAndStickers",
		// "GuildIntegrations", // unneeded
		// "GuildWebhooks", // unneeded
		// "GuildInvites", // unneeded currently
		// "GuildVoiceStates", // unneeded
		// "GuildPresences", // unneeded
		"GuildMessages",
		"GuildMessageReactions",
		// "GuildMessageTyping", // unneeded
		"DirectMessages",
		"DirectMessageReactions",
		// "DirectMessageTyping", // unneeded
		"MessageContent", // privileged
		// "GuildScheduledEvents", // unneeded
		// "AutoModerationConfiguration", // not needed yet
		// "AutoModerationExecution" // not needed yet
	],
});

//eslint-disable-next-line @typescript-eslint/no-empty-function, @typescript-eslint/no-unused-vars
function ignorePromise(_p: Promise<unknown>) {}

export const docsGenMode = process.argv.includes("--gen-docs");

log.info("Starting inter·punct bot");
if (docsGenMode) log.info("] Docs gen mode active");
if (!docsGenMode && edgeSocketDir()) {
	// The edge (src/edge) holds the token, runs the shards and adds the token to REST calls.
	// discord.js still needs a token string: this placeholder is what the edge replaces.
	ignorePromise((async () => {
		const gateway = await connectEdgeGateway(client.options.intents.bitfield);
		log.info("Gateway through the edge", {shards: gateway.shardIds.join(","), shard_count: gateway.shardCount});
		client.options.shards = gateway.shardIds;
		client.options.shardCount = gateway.shardCount;
		client.options.ws = {...client.options.ws, buildStrategy: gateway.strategy};
		await client.login("token-held-by-the-edge");
	})().catch(e => {
		log.error("Could not connect through the edge", {error: String(e)});
		process.exit(1);
	}));
} else if (!docsGenMode) {
	const token = readToken();
	if (!token)
		throw new Error(
			"Token not provided, bot cannot start. Configure in config/config.json",
		);
	ignorePromise(client.login(token));
}

// Metrics hook points (src/metrics.ts). The transport swap (Phase 6) re-attaches these
// to @discordjs/ws / @discordjs/rest.
client.on("raw", (packet: {t?: string | null}) => metrics.gatewayEvent(packet.t));
client.on("shardReady", () => metrics.gatewayConnection("ready"));
client.on("shardResume", () => metrics.gatewayConnection("resumed"));
client.on("shardReconnecting", () => metrics.gatewayConnection("reconnecting"));
client.on("shardDisconnect", (ev, id) => {
	metrics.gatewayConnection("disconnected");
	log.warn("gateway disconnected", {shard_id: id, code: ev.code});
});
client.rest.on("response", (req, res) => {
	metrics.restResponse(req.method, req.path, res.status);
	// the edge (src/edge/rest-proxy.ts) marks the requests its policy refused
	const refused = res.headers.get("x-interpunct-edge-refused");
	if (refused === "route" || refused === "mention" || refused === "rate" || refused === "body") metrics.proxyRefused(refused);
});
client.rest.on("rateLimited", rl => {
	metrics.restRateLimited(rl.global);
	log.info("REST rate limited", {global: rl.global, route: metrics.routeTemplate(rl.route), wait_ms: rl.timeToReset});
});
metrics.setGatewayInfo(() => ({ping: client.ws.ping, ready: client.ws.status === Discord.Status.Ready}));
client.on("ready", () => {
	(async () => {
		const pth = statePath(".restarting");
		const [channelid, msgid, timems] = (
			await fs.readFile(pth, "utf-8")
		).split(":");
		await fs.unlink(pth);
		const channel = client.channels.resolve(
			channelid,
		) as Discord.TextChannel;
		const message = await channel.messages.fetch(msgid);
		await channel.send(
			message.content.substr(0, message.content.lastIndexOf(",")) +
				", <:success:508840840416854026> Bot restarted in " +
				durationFormat(new Date().getTime() - +timems) +
				".",
		);
		await message.delete();
	})().catch(() => {});
	(async () => {
		const pth = statePath(".restarting_interaction");
		const {route, time} = JSON.parse(
			await fs.readFile(pth, "utf-8")
		) as {route: string, time: number};
		await fs.unlink(pth);
		await (client as any).api(route).patch({data: {
			content: "✓, Bot restarted in "+durationFormat(Date.now() - time),
		}});
	})().catch(() => {});

	// one scheduler for the whole timed_events_at2 table (the events are REST calls, any shard can run them)
	initializeTimedEvents({scheduler: isFirstProcess(client)});
});
// ip!stats across bot processes behind the edge (the launcher asks every process)
initProcessStats(client);

// Liveness for the host's uptime check (NixOS module, INTERPUNCT_HEARTBEAT=1): every 30 s,
// touch $STATE/heartbeat/shard-<id> for each of this process's shards whose gateway
// connection is ready, and write the total shard count to $STATE/heartbeat/shard-count.
// A systemd timer pings the external monitor only if every shard's file is fresh.
if (process.env.INTERPUNCT_HEARTBEAT) {
	const beat = () => {
		const ready = client.ws.shards.filter(s => s.status === Discord.Status.Ready).map(s => s.id);
		if (!ready.length) return;
		const now = String(Date.now());
		fs.mkdir(statePath("heartbeat"), {recursive: true})
			.then(() => Promise.all([
				...ready.map(id => fs.writeFile(statePath("heartbeat", "shard-" + id), now, "utf-8")),
				fs.writeFile(statePath("heartbeat", "shard-count"), String(client.options.shardCount ?? 1), "utf-8"),
			]))
			.catch(e => log.warn("heartbeat write failed", {err: e}));
	};
	client.on("ready", beat);
	setInterval(beat, 30_000).unref();
}

export default client;
