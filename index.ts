import { mentionsIn, pingUsers, withUsers } from "./src/mentions";
import * as Discord from "discord.js";
import * as d from "discord-api-types/v10";

import client, { core, guildState } from "./bot";
import { messages, safe } from "./messages";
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
import { globalConfig, listingToken } from "./src/config";
import Database, { Event } from "./src/Database";
import Info, { memberCanManageRole, handleReactions } from "./src/Info";
import * as nr from "./src/NewRouter";
import { dgToDiscord } from "./src/parseDiscordDG";
import { handleList } from "./src/commands/quote";
import { createTimer } from "./src/commands/fun/helpers";
import {
	findAllProvidedRoles,
	getRankSuccessMessage,
} from "./src/commands/role";
import { getGuilds } from "./src/ShardHelper";
import { sendPinBottom } from "./src/commands/channelmanagement";

import * as SlashCommandManager from "./src/SlashCommandManager";
import { framework, textMessageOf } from "./src/bot/framework/runtime";
import {
	getPanelByInfo,
	encodePanel,
	displayPanel,
} from "./src/commands/fun/buttongames/paneleditor";
import {
	cancelAllEventsForSearch,
	queueEvent,
	stopTimedEvents,
} from "./src/fancy/lib/TimedEventsAt2";
import { autodeleteAllowed } from "./src/autodeletePause";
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

export let serverStartTime = 0;

export const production = process.env.NODE_ENV === "production";

export type ErrorWithID = Error & { errorCode: string };

export function wrapErrorAddID(error: Error): ErrorWithID {
	if (typeof error !== "object")
		error = new Error("primitive error: " + error);
	(error as ErrorWithID).errorCode = Math.floor(
		Math.random() * 1000000000000000,
	).toString(36);
	return error as ErrorWithID;
}

export async function ilt<T>(
	v: Promise<T> /*, reason: string (added to error message)*/,
	reason: string | false,
): Promise<
	{ error: ErrorWithID; result: undefined } | { error: undefined; result: T }
> {
	let result: T;
	try {
		result = await v;
	} catch (error) {
		const ewid = wrapErrorAddID(error as Error);
		if (typeof reason === "string") {
			void reportILTFailure(ewid, new Error(reason));
		}
		return { error: ewid, result: undefined };
	}
	return { result, error: undefined };
}

export function perr(
	v: Promise<unknown> /*, reason: string (added to error message)*/,
	reason: string | false,
): void {
	void ilt(v, reason);
}

nr.globalCommand(
	"/help/depricated/spoiler",
	"spoiler",
	{
		usage: "spoiler {Required|message}",
		description: "send a spoiler",
		examples: [],
		perms: {
			raw_message: true,
			bot: ["manage_messages"],
		},
	},
	nr.passthroughArgs,
	async ([msgt], info) => {
		let msg = msgt;
		if (msg && !msg.includes("||")) {
			msg = "||" + msg + "||";
		}
		msg = info.message.author.toString() + " sent a spoiler: " + msg;
		const attch = [...(info.raw_message?.attachments.values() ?? [])];
		if (attch.length === 0) return info.error("Attach an image.");
		if (attch.length > 1) return info.error("Attach only one image.");
		await info.channel.send({
			content: msg,
			files: [
				{
					attachment: attch[0].url,
					name: "SPOILER_" + (attch[0].name ?? "spoiler"),
					spoiler: true,
				},
			],
			allowedMentions: { parse: [], roles: [], users: [] },
		});
		perr(info.message.delete(), "Deleting original message for spoiler");
		// if(er) send message...
	},
);

depricate("spaceChannels", "channels spacing", "2.0"); // 1.0 -> 2.0
remove(
	"channels spacing",
	"Unfortunately, discord has removed the ability for bots to put spaces in channel names.",
);
nr.globalAlias("send", "channels sendMany");

// usage.add("channels", require("./src/commands/channelmanagement")); !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

// router.add("help", [], async (cmd, info, next) => {
// 	await info.result(
// 		messages.help(info, info.db ? await info.db.getLists() : {}),
// 	);
// });

nr.globalAlias("messages set welcome", "settings events welcome");
nr.globalAlias("messages set goodbye", "settings events goodbye");
nr.globalAlias("log download", "downloadLog");
nr.globalAlias("log reset", "resetLog");
remove("listRoles", "3.0");
remove(
	"settings listroles",
	"Discord now has a builtin way for you to get the ID of roles by right clicking a role in the Roles section of settings. Also, most interpunct commands will now accept a role name instead of ID.",
	"3.0",
);

function depricate(oldcmd: string, newcmd: string, version = "3.0") {
	nr.globalCommand(
		"/help/depricated/" + oldcmd.toLowerCase().replace(" ", "/"),
		oldcmd.toLowerCase(),
		{
			usage: oldcmd.toLowerCase(),
			description: "depricated",
			examples: [],
			perms: {},
		},
		nr.list(),
		async ([], info) => {
			return await info.error(
				`\`${oldcmd}\` has been renamed to \`${newcmd}\` as part of Interpunct Bot ${version}. See \`help\` for more information. Join the support server in \`about\` if you have any issues.`,
			);
		},
	);
}

function remove(oldcmd: string, reason: string, version = "3.0") {
	nr.globalCommand(
		"/help/removed/" + oldcmd.toLowerCase(),
		oldcmd.toLowerCase(),
		{
			usage: oldcmd.toLowerCase(),
			description: "removed",
			examples: [],
			perms: {},
		},
		nr.passthroughArgs,
		async ([], info) => {
			return await info.error(
				messages.failure.command_removed(info, oldcmd, version, reason),
			);
		},
	);
}

depricate("settings prefix", "set prefix [new prefix]");
depricate("settings lists", "lists [add/edit/remove]");
depricate("settings discmoji", "emoji");
depricate("settings rankmoji", "emoji");
remove(
	"settings permreplacements",
	"Permreplacements were never tested and probably didn't work.",
);
depricate("settings speedrun", "speedrun <add/remove/default>");
depricate("settings nameScreening", "autoban");
depricate("settings logging", "log <enable/disable>");
depricate("settings events", "messages");
depricate(
	"settings unknownCommandMessages",
	"set show unknown command [always/admins/never]",
);
depricate(
	"settings commandFailureMessages",
	"set show errors [always/admins/never]",
);
depricate("settings autospaceChannels", "space channels automatically");
depricate("settings", "help");

/*

# ip!settings prefix [new prefix...]
# ip!settings lists [list] [pastebin id of list|remove]
# ip!settings discmoji restrict [role id] [emoji|emoji id]
# ip!settings discmoji unrestrict [role id] [emoji|emoji id]
# ip!settings discmoji list [emoji|emoji id]
 @ ip!settings rankmoji
 @ ip!settings rankmoji add [role id] [emoji]
 @ ip!settings rankmoji remove [role id|emoji]
 @ ip!settings rankmoji channel [channel]
# ip!settings permreplacements
# ip!settings permreplacements set [perm] [replacementID]
# ip!settings permreplacements remove [perm]
# ip!settings speedrun [abbreviation] [category]
# ip!settings nameScreening
# ip!settings nameScreening add [name parts...]
# ip!settings nameScreening remove [name parts...]
# ip!settings logging [true|false]
# ip!settings events welcome [none|welcome @s/%s message...]
# ip!settings events goodbye [none|goodbye @s/%s message...]
# ip!settings unknownCommandMessages [true|false]
# ip!settings commandFailureMessages [true|false]
# ip!settings autospaceChannels [true|false]
# ip!settings listRoles [true|false]
# ip!ping
# ip!speedrun rules [category...]
# ip!speedrun leaderboard [top how many?] [category...]
# ip!log download
# ip!log reset
 @ ip!purge [msgs to delete]
# ip!spoiler [message...]
# ip!channels spacing [space|dash]
# ip!channels sendMany [...message] [#channels #to #send #to]
# ip!about
# ip!crash
*/

/**
 * A text command that isn't a built-in one: a custom command / quote list, a help page,
 * or an unknown command. Returns which, for the usage counters (src/usage.ts).
 */
async function unknownCommandHandler(
	cmd: string,
	info: Info,
): Promise<"custom_command" | "docs_page" | "unknown"> {
	const guildId = info.guild?.id;
	if (info.db) {
		const lists = await info.db.getCustomCommands(); // TODO info.db.lists
		const listNames = Object.keys(lists);
		for (const listName of listNames) {
			if (
				cmd.toLowerCase().startsWith(listName.toLowerCase()) &&
				(cmd.substr(listName.length).trim() !==
					cmd.substr(listName.length) ||
					!cmd.substr(listName.length))
			) {
				const args = cmd.substr(listName.length).trim();
				// eslint-disable-next-line local/no-proto-key-lookup -- listName is one of Object.keys(lists)
				const ll = lists[listName];
				// the type only: the name is user content
				countEvent("custom_command", ll.type, guildId);
				if (ll.type === "list") {
					await handleList(listName, ll.pastebin, args, info);
					return "custom_command";
				}
				if (ll.type === "command") {
					if (args) await info.error("No args.");
					else await info.result(ll.text);
					return "custom_command";
				}
				if (ll.type === "sendpanel") {
					if (info.guild == null) {
						await info.error("not in guid");
						return "custom_command";
					}
					const panelcont = await getPanelByInfo(
						info.guild.id,
						ll.guild_command_name,
					);
					if (panelcont == null) {
						await info.error(
							"Error displaying panel, it no longer exists. Named: [" +
								ll.guild_command_name +
								"]. tell a server mod to do command /delete or something.",
						);
						return "custom_command";
					}
					const display_res = displayPanel(
						encodePanel(panelcont.saved_state),
						info,
						"error",
					);
					if (display_res.result === "error") {
						await info.error(
							"Error displaying a panel: " + display_res.error,
						);
						return "custom_command";
					}

					await client.rest.post(
						Routes.channelMessages(info.message.channel.id),
						{
							body: display_res.message,
						},
					);
					return "custom_command";
				}
				assertNever(ll);
			}
		}
	}

	const autoResolution = "/" + cmd.trim().split(" ").join("/");
	const docsPage =
		nr.globalDocs["/help" + autoResolution] ||
		nr.globalDocs[autoResolution];
	if (docsPage) {
		const bodyText = dgToDiscord(docsPage.body, info);
		await info.result(
			// dgToDiscord(`{Var|bodyText}\n\n{Bold|Full Help}: {Link|${url}}`) // concept
			(
				bodyText +
				"\n\n" +
				"**Full Help**: <" +
				nr.docsURL(docsPage.path) +
				"?syntax=text" +
				">"
			).replace(/\n\n+/g, "\n\n"),
		);
		return "docs_page";
	}

	const unknownCommandMessages = info.db
		? await info.db.getUnknownCommandMessages()
		: "always";
	if (
		unknownCommandMessages === "always" ||
		(unknownCommandMessages === "admins" &&
			(await info.theyHavePermsToManageBot()))
	) {
		if (/^[^a-zA-Z]/.exec(cmd)) {
			// for people using different prefixes like $ so $10 doesn't trigger
			countEvent("unknown_command", "not_replied", guildId);
			return "unknown";
		}
		countEvent("unknown_command", "replied", guildId);
		await info.errorAlways(messages.failure.command_not_found(info, cmd));
		return "unknown";
	} // else do nothing
	countEvent("unknown_command", "not_replied", guildId);
	return "unknown";
}

async function updateActivity() {
	log.debug("posting activity");
	if (client.user) {
		const count = await getGuilds(client);
		client.user.setPresence({
			activities: [
				{
					name:
						count === -1
							? "ip!help on a bunch of servers"
							: `ip!help on ${count} servers`,
					type: Discord.ActivityType.Watching,
					url: "https://interpunct.info/",
				},
			],
			status: production ? "online" : "idle",
		});
		const dbgToken = listingToken("discord.bots.gg");
		if (count !== -1 && dbgToken) {
			const fres = await fetch(
				"https://discord.bots.gg/api/v1/bots/" +
					client.user.id +
					"/stats",
				{
					method: "POST",
					headers: {
						Accept: "application/json",
						"Content-Type": "application/json",
						Authorization: dbgToken,
					},
					body: JSON.stringify({
						guildCount: count, //client.guilds.cache.size,
						// shardCount: client.shard ? client.shard.count : 1,
						// shardId: client.shard ? client.shard.ids[0] : 1,
					}),
					// ^ or, post {guildCount: count on this shard, shardCount: count, shardId: number}
				},
			);
			log.info("discord.bots.gg server count posted", {
				status: fres.status,
			});
		}
		const tggToken = listingToken("top.gg");
		if (count !== -1 && tggToken) {
			const fres = await fetch(
				"https://top.gg/api/bots/" + client.user.id + "/stats",
				{
					method: "POST",
					headers: {
						Accept: "application/json",
						"Content-Type": "application/json",
						Authorization: tggToken,
					},
					body: JSON.stringify({
						server_count: count,
					}),
				},
			);
			log.info("top.gg server count posted", { status: fres.status });
		}
	}
	log.debug("activity posted");
	// if(process.env.NODE_ENV !== "production") return; // only production should post
	// let options = {
	// 	url: `https://bots.discord.pw/api/bots/${config.bdpid}/stats`,
	// 	headers: {
	// 		Authorization: config["bots.discord.pw"]
	// 	},
	// 	json: {
	// 		server_count: count // eslint-disable-line camelcase
	// 	}
	// };
	// request.post(options, (er, res) => {});
}

export function shouldIgnore(user: Discord.User): boolean {
	return user.bot && !globalConfig.testing?.users?.includes(user.id);
}

client.on("warn", (w) => log.warn("discord.js warning", { warning: w }));

client.on("ready", () => {
	log.info("Ready");
	serverStartTime = new Date().getTime();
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

function streplace(str: string, eplace: { [key: string]: string }) {
	const uids = new Map<string, string>();
	Object.keys(eplace).forEach((key) => {
		const uid = "!!!{{<>::}}" + Math.random().toString(36);
		uids.set(key, uid);
		str = str.split(key).join(uid);
	});
	Object.keys(eplace).forEach((key) => {
		// eslint-disable-next-line local/no-proto-key-lookup -- key is one of Object.keys(eplace)
		str = str.split(uids.get(key)!).join(eplace[key]);
	});
	return str;
}

/** src/mentions.ts's AllowedMentions as the API type (its "everyone" is the enum's value). */
function apiMentions(m: {
	parse: "everyone"[];
	users: string[];
	roles: string[];
}): d.APIAllowedMentions {
	return {
		parse: m.parse.map(() => d.AllowedMentionsTypes.Everyone),
		users: m.users,
		roles: m.roles,
	};
}

/** discord.js's member.displayName from a raw member: nickname, else global name, else username. */
function displayName(m: {
	nick?: string | null;
	user: { username: string; global_name?: string | null };
}): string {
	return m.nick ?? m.user.global_name ?? m.user.username;
}

/** A member joined (raw GUILD_MEMBER_ADD): name-screening autoban, then the welcome message. */
async function guildMemberAdd(member: d.GatewayGuildMemberAddDispatchData) {
	const guildId = member.guild_id;
	const userId = member.user.id;
	const name = displayName(member);
	const db = new Database(guildId);
	const nameParts = (await db.getAutoban()).filter((screen) =>
		name.toLowerCase().includes(screen.toLowerCase()),
	);
	if (nameParts.length > 0) {
		// if any part of name contiains screen. Bannable (discord.js's member.bannable): the
		// bot outranks them and has Ban Members, from our own guild state
		const botRoles = guildState.botRoles(guildId);
		const botPerms =
			botRoles && client.user
				? guildState.guildPermissions(guildId, client.user.id, botRoles)
				: undefined;
		const bannable =
			guildState.botOutranks(guildId, userId, member.roles) === true &&
			botPerms !== undefined &&
			(botPerms & Discord.PermissionFlagsBits.BanMembers) !== 0n;
		if (bannable) {
			await client.rest.put(Routes.guildBan(guildId, userId), {
				body: {},
				reason: `Name contains dissallowed words: ${nameParts.join(`, `)}`,
			});
		} else {
			await db.addError(
				safe`Unable to ban user named ${name}, possibly because interpunct bot does not have permission to ban members.`,
				"name screening",
			);
		}
	}

	const events = await db.getEvents();
	if (events.userJoin) {
		await runEvent("welcome", events.userJoin, db, guildId, userId, {
			"{Mention}": `<@${userId}>`,
			"{Name}": safe(name),
		}); // should (usually) not error
	}
}

core.on(d.GatewayDispatchEvents.GuildMemberAdd, ({ data }) => {
	perr(guildMemberAdd(data), "member joined");
});

function tsAssert<V>(a: any): a is V {
	return !!a || true;
}

export function assertNever(value: never): never {
	throw new Error("Never! " + JSON.stringify(value));
}

async function runEvent(
	which: "welcome" | "goodbye",
	event: Event,
	db: Database,
	guildId: string,
	member_id: string,
	vars: { [key: string]: string },
) {
	if (event.action === "none") {
		return;
	} else if (event.action === "message") {
		let channel = event.channel;
		if (channel === "{SystemMessagesChannel}") {
			const systemChannel = guildState.systemChannel(guildId);
			if (!systemChannel)
				return await db.addError(
					"/errors/ipscript/system-channel-not-set",
					"unused",
				);
			channel = systemChannel;
		}
		// our own guild state (src/transport/guilds.ts), not discord.js's channel cache
		const channelType =
			guildState.channelGuild(channel) === guildId
				? guildState.channelType(channel)
				: undefined;
		if (channelType === undefined) {
			return await db.addError(
				"/errors/ipscript/channel-id-not-found",
				"",
			);
		}
		if (channelType !== (Discord.ChannelType.GuildText as number)) {
			return await db.addError(
				"/errors/ipscript/channel-not-text-channel",
				"",
			);
		}
		await core.api.channels.createMessage(channel, {
			content: streplace(event.message, vars),
			// what the setter could ping, decided when it was set (older configs:
			// the text had its mentions stripped at set time unless the setter had
			// Mention Everyone); {Mention} pings the member
			allowed_mentions: apiMentions(
				withUsers(
					event.mentions ?? mentionsIn(event.message),
					event.message.includes("{Mention}") ? [member_id] : [],
				),
			),
		});
		countEvent("member_message", which, guildId);
		return;
	} else {
		return assertNever(event);
	}
}

/** A member left or was removed (raw GUILD_MEMBER_REMOVE): the goodbye message. */
core.on(d.GatewayDispatchEvents.GuildMemberRemove, ({ data }) => {
	perr(
		(async () => {
			if (!guildState.has(data.guild_id)) return;
			const db = new Database(data.guild_id);
			const events = await db.getEvents();
			if (events.userLeave) {
				// the event has the user, not the member: {Name} is their global name or username
				await runEvent(
					"goodbye",
					events.userLeave,
					db,
					data.guild_id,
					data.user.id,
					{
						"{Mention}": `<@${data.user.id}>`,
						"{Name}": safe(
							data.user.global_name ?? data.user.username,
						),
					},
				); // should (usually) not error
			}
		})(),
		"member left.",
	);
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

/**
 * One short line per command. Never the message content: only ids and the
 * matched command name (or "unknown"/"/slashname").
 */
export function logCommand(
	guild_id: string | undefined,
	channel_id: string | undefined,
	author_id: string | undefined,
	route: string,
): void {
	log.info(
		`[cmd] guild=${guild_id || "DM"} channel=${channel_id ?? "-"} user=${author_id ?? "-"} route=${JSON.stringify(route)}`,
	);
}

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

/**
 * Whether the bot may delete a message by `authorId` in `channelId` now, from our own guild
 * state (src/transport/guilds.ts: roles, overwrites, the bot's roles). Its own messages need
 * no permission; unknown means yes.
 */
function botCanDelete(channelId: string, authorId: string): boolean {
	if (authorId === client.user?.id) return true;
	const perms = guildState.botPermissionsFor(channelId);
	if (perms === undefined) return true;
	const need =
		Discord.PermissionFlagsBits.ManageMessages |
		Discord.PermissionFlagsBits.ViewChannel;
	return (perms & need) === need;
}

/**
 * Autodelete rules (`ip!autodelete`), on the raw MESSAGE_CREATE: the rule matching reads the
 * payload (channel, author, content, attachments, the member's roles), permissions come from
 * our own guild state. Any guild message, the bot's own and webhooks' included.
 */
async function applyAutodelete(
	msg: d.GatewayMessageCreateDispatchData,
): Promise<void> {
	const guildId = msg.guild_id;
	if (!guildId) return;
	const db = new Database(guildId);
	const autodelete = await db.getAutodelete();
	if (autodelete.rules.length === 0) return;
	const memberRoles = msg.member?.roles; // undefined for webhook messages: they have no roles

	for (const rule of autodelete.rules) {
		let deleteMsg = false;
		if (rule.type === "channel" && msg.channel_id === rule.channel) {
			deleteMsg = true;
		} else if (
			rule.type === "textonly" &&
			msg.channel_id === rule.channel
		) {
			if (
				!msg.author.bot &&
				msg.attachments.length === 0 &&
				(msg.components ?? []).length === 0 &&
				msg.embeds.length === 0 &&
				!(
					msg.content.includes("http://") ||
					msg.content.includes("https://")
				)
			) {
				deleteMsg = true;
			}
		} else if (rule.type === "user" && msg.author.id === rule.user) {
			deleteMsg = true;
		} else if (
			rule.type === "prefix" &&
			msg.content.startsWith(rule.prefix)
		) {
			deleteMsg = true;
		} else if (rule.type === "role" && memberRoles?.includes(rule.role)) {
			deleteMsg = true;
		} else if (
			rule.type === "counting" &&
			msg.channel_id === rule.channel
		) {
			// TODO counting
		}
		const apply_to_only = rule.apply_roles?.include_only || [];
		const exclude_roles = rule.apply_roles?.exclude || [];

		if (deleteMsg) {
			const has_exclude = exclude_roles.some((v) =>
				memberRoles?.includes(v),
			);
			const has_apto = apply_to_only.some((v) =>
				memberRoles?.includes(v),
			);
			if (!has_apto && apply_to_only.length > 0) deleteMsg = false;
			if (has_exclude) deleteMsg = false;
		}
		if (!deleteMsg) continue;

		countEvent("autodelete", rule.type, guildId);
		// these rule types decide on the message's text (Message Content intent)
		if (rule.type === "prefix")
			countEvent("message_content", "autodelete_prefix", guildId);
		if (rule.type === "textonly")
			countEvent("message_content", "autodelete_textonly", guildId);
		if (typeof rule.duration === "number") {
			// {{DoNotDelete}} from someone with Manage Messages in the channel (webhooks: yes)
			const authorPerms = memberRoles
				? guildState.permissionsFor(
						msg.channel_id,
						msg.author.id,
						memberRoles,
					)
				: undefined;
			const authorManagesMessages =
				authorPerms === undefined ||
				(authorPerms & Discord.PermissionFlagsBits.ManageMessages) !==
					0n;
			if (
				msg.content.includes("{{DoNotDelete}}") &&
				authorManagesMessages
			) {
				// bypass rule
				countEvent(
					"message_content",
					"autodelete_donotdelete",
					guildId,
				);
			} else if (
				await autodeleteAllowed(
					db,
					guildId,
					rule,
					msg.channel_id,
					botCanDelete(msg.channel_id, msg.author.id),
				)
			) {
				await queueEvent(
					{
						for_guild: guildId,
						search: "AUTODELETE:" + msg.id,
						content: {
							kind: "delete_message",
							channel_id: msg.channel_id,
							message_id: msg.id,
						},
					},
					rule.duration,
				);
			}
		} else if (rule.duration.type === "autoreact") {
			// TODO
		} else if (rule.duration.type === "autopublish") {
			try {
				await client.rest.post(
					Routes.channelMessageCrosspost(msg.channel_id, msg.id),
				);
			} catch (e) {
				// 40033: someone already published it
				if (discordErrorCode(e) !== 40033) throw e;
			}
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

// 'edit message' is also emitted when pinned messages update so we can use that instead
core.on(d.GatewayDispatchEvents.MessageCreate, ({ data: msg }) => {
	if (msg.guild_id == null) return;
	const guild_id = msg.guild_id;
	if (msg.type === d.MessageType.ChannelPinnedMessage) {
		if (msg.message_reference != null) {
			cancelAllEventsForSearch(
				"AUTODELETE:" + msg.message_reference.message_id,
			).catch((e) => {
				reportError(guild_id, "CancelPin", e, {
					channel_id: msg.channel_id,
					message_id: msg.message_reference?.message_id,
				});
			});
		}
	}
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

const ignoreReactionsOnFrom = new Set<string>();

async function rankingMessageReactionAdd(
	reaction: Discord.MessageReaction,
	user: Discord.User | Discord.PartialUser,
	db: Database,
): Promise<boolean> {
	let msg = reaction.message;
	if (!msg.guild) return false;

	const reactor = msg.guild.members.resolve(user.id);
	if (!reactor) {
		return false;
	}

	// now there needs to be some filtering system or something
	// to ignore most reactions
	if (reaction.emoji instanceof Discord.ReactionEmoji) {
		return false;
	}

	const irfKey = msg.guild.id + "|" + msg.id + "|" + user.id;
	if (ignoreReactionsOnFrom.has(irfKey)) return false;
	ignoreReactionsOnFrom.add(irfKey);

	const qr = await db.getQuickrank();

	const isManager = qr.managerRole && reactor.roles.cache.has(qr.managerRole);
	if (!(isManager || reactor.permissions.has("ManageRoles"))) {
		ignoreReactionsOnFrom.delete(irfKey);
		return false; // bad person
	}

	const hndlr = qr.emojiAlias[reaction.emoji.id];
	if (!hndlr) {
		ignoreReactionsOnFrom.delete(irfKey);
		return false;
	}
	// guild text channels always are; this narrows the type for the replies below
	const channel = msg.channel;
	if (!channel.isSendable()) {
		ignoreReactionsOnFrom.delete(irfKey);
		return false;
	}

	const roleIDs = [hndlr.role];
	let rank = false;

	const timer = createTimer([
		60 * 1000,
		async () => {
			// timer over.
		},
	]);

	if (msg.partial) msg = await msg.fetch();

	const huser = user;
	const rxnh = handleReactions(msg, async (gotrx, gotuser) => {
		if (huser.id !== gotuser.id) return;
		const gotmsg = gotrx.message;
		if (!gotmsg.guild) {
			return;
		}
		const gotusr = gotmsg.guild.members.resolve(gotuser);
		if (!gotusr) {
			return;
		}
		if (gotrx.emoji instanceof Discord.ReactionEmoji) {
			if (gotrx.emoji.name === "✅") {
				rank = true;
				timer.end();
				return;
			}
			return;
		}

		const gothndlr = qr.emojiAlias[gotrx.emoji.id];
		if (!gothndlr) {
			return;
		}

		roleIDs.push(gothndlr.role);
	});

	const myreaxn = await msg.react("✅");

	await timer.over();
	rxnh.end();

	ignoreReactionsOnFrom.delete(irfKey);

	const guild = msg.guild!;

	if (!rank) {
		await myreaxn.remove();
		return true;
	}

	let member = await msg.guild?.members.fetch(msg.author);
	if (!member) {
		await channel.send({
			content:
				reactor.toString() +
				", Member " +
				msg.author.toString() +
				" not found. Are they still on the server?",
			allowedMentions: pingUsers(reactor.id),
		});
		return true;
	}
	if (member.id === client.user!.id) {
		// oop
		// check if in ticket
		const ticket_info = await db.getTicket();

		if (
			(reaction.message.channel as Discord.TextChannel).parentId ===
			ticket_info.main.category
		) {
			const topic = (reaction.message.channel as Discord.TextChannel)
				.topic;

			if (topic) {
				const ticket_user = /\d+/.exec(topic);
				if (ticket_user) {
					member = await msg.guild?.members.fetch(ticket_user[0]);

					if (!member) {
						await channel.send({
							content:
								reactor.toString() +
								", Member " +
								msg.author.toString() +
								" not found. Are they still on the server?",
							allowedMentions: pingUsers(reactor.id),
						});
						return true;
					}
				}
			}
		}
	}

	const rolesToGive: Discord.Role[] = [];
	const rolesAlreadyGiven: Discord.Role[] = [];

	const allRoleIDsToGive = findAllProvidedRoles(roleIDs, qr);
	for (const roleID of allRoleIDsToGive) {
		const role = guild.roles.resolve(roleID);
		if (!role) {
			await channel.send({
				content: reactor.toString() + ", :x: Role not found.",
				allowedMentions: pingUsers(reactor.id),
			}); // TODO simplified info things for sending successes and failures to channels but that can specify a user to reply to
			return true;
		}
		if (member.roles.cache.has(roleID)) {
			rolesAlreadyGiven.push(role);
			continue;
		}
		rolesToGive.push(role);

		if (!memberCanManageRole(reactor, role) && !isManager) {
			await channel.send({
				content:
					reactor.toString() +
					", :x: You do not have permission to manage " +
					messages.role(role) +
					".",
				allowedMentions: pingUsers(reactor.id),
			}); // TODO info.docs^^
			return true;
		}

		if (!memberCanManageRole(await guild.members.fetchMe(), role)) {
			await channel.send({
				content:
					reactor.toString() +
					", :x: I do not have permission to manage " +
					messages.role(role) +
					".",
				allowedMentions: pingUsers(reactor.id),
			}); // TODO info.docs^^
			return true;
		}
	}

	// if (!(await permTheyCanManageRole(reactor, role))) return;
	// if (!(await permWeCanManageRole(reactor, role))) return;

	const reason =
		"Given by " + reactor.toString() + " (" + reactor.displayName + ")";
	await member.roles.add(rolesToGive, reason);

	await channel.send(
		getRankSuccessMessage(
			reactor,
			member,
			rolesToGive,
			rolesAlreadyGiven,
			roleIDs,
		),
	);

	// if(msg.reactions.has("546938940389589002") && msg.reactions.get(546938940389589002).users.contains(user)) // incase they uncheck
	return true;
}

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

export async function reportILTFailure(
	message: ErrorWithID,
	reason: Error,
): Promise<void> {
	// `reason` is a code-defined description like "running command help".
	reportError("0", "ilt", message, { route: reason.message });
}

export function logError(
	message: Error,
	_atEveryone = true,
	additionalDetails?: Error,
): void {
	void (async () => {
		const finalMsg = `ERROR CODE: \`${
			(message as ErrorWithID).errorCode
		}\`!!. ${
			additionalDetails
				? `Details: ${additionalDetails.toString()}

**Stacktrace**:
\`\`\`
${additionalDetails.stack || "errno"}
\`\`\``
				: ""
		}

There was an error

**Stacktrace**:
\`\`\`
${message.stack || "errno"}
\`\`\`
`;
		await sendMessageToErrorReportingChannel(finalMsg);
	})();
}

process.on("unhandledRejection", (reason: any, p) => {
	metrics.unhandledRejection();
	log.error("unhandled rejection", { err: reason });
	// process.exit(1);
	// console.log(p);
	// console.log(reason);
	// reason.errorCode = "Unhandled Rejection; No Error Code";
	// ignorePromise(logError(reason)); // no error code
});

export async function sendMessageToErrorReportingChannel(
	message: string,
): Promise<void> {
	// !!!! SHARDING: this does not work with sharding
	log.error(message);

	// const serverID = globalConfig.errorReporting?.server; // this could be used to make sure this is the right shard. right now error reporting will not yet work across shards. or it could just be unused and channelid could be used for shards.
	const channelID = globalConfig.errorReporting?.channel;

	if (!channelID) {
		log.warn(
			"error reporting channel not configured; the report above was not sent",
		);
		return;
	}

	try {
		const channel: Discord.TextChannel = client.channels.resolve(
			channelID,
		)! as Discord.TextChannel;
		await channel.send(message);
	} catch (e) {
		log.warn("could not send to the error reporting channel", { err: e });
		// process.exit(1); // if an error message failed to report, it is likely the bot can no longer reach discord or something else bad happened
	}
}
