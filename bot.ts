import * as Discord from "discord.js";
import { globalConfig } from "./src/config";
import { promises as fs } from "fs";
import path from "path";
import { durationFormat } from "./src/durationFormat";
import { initHelper } from "./src/ShardHelper";
import { initializeTimedEvents } from "./src/fancy/lib/TimedEventsAt2";
const client = new Discord.Client({
	// DISCORD_API_URL lets the test harness point the bot at a fake Discord.
	// The gateway URL is fetched over REST, so this redirects the gateway too.
	...(process.env.DISCORD_API_URL ? { rest: { api: process.env.DISCORD_API_URL } } : {}),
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

console.log("Starting inter·punct bot");
if (docsGenMode) console.log("] Docs gen mode active");
if (!docsGenMode) {
	if (!globalConfig.token)
		throw new Error(
			"Token not provided, bot cannot start. Configure in config/config.json",
		);
	ignorePromise(client.login(globalConfig.token));
}

client.on("rateLimit", rl => {
	console.log("Client ratelimited", rl);
});
client.on("ready", () => {
	(async () => {
		const pth = path.join(process.cwd(), ".restarting");
		const [channelid, msgid, timems] = (
			await fs.readFile(pth, "utf-8")
		).split(":");
		await fs.unlink(pth);
		const channel = client.channels.resolve(
			channelid,
		) as Discord.TextChannel;
		const message = await channel.messages.fetch(msgid)!;
		await channel.send(
			message.content.substr(0, message.content.lastIndexOf(",")) +
				", <:success:508840840416854026> Bot restarted in " +
				durationFormat(new Date().getTime() - +timems) +
				".",
		);
		await message.delete();
	})().catch(() => {});
	(async () => {
		const pth = path.join(process.cwd(), ".restarting_interaction");
		const {route, time} = JSON.parse(
			await fs.readFile(pth, "utf-8")
		) as {route: string, time: number};
		await fs.unlink(pth);
		await (client as any).api(route).patch({data: {
			content: "✓, Bot restarted in "+durationFormat(Date.now() - time),
		}});
	})().catch(() => {});

	initializeTimedEvents();

	if (client.shard) {
		initHelper(client.shard);
	}
});

export default client;
