// Messages and reactions, on @discordjs/core (plans/framework.md 2.10, 2.11).
//
// A message: the collectors watching its channel, then every feature's message hook, then
// (unless it is from a bot) the prefix, the longest command name over one registry of
// framework commands and the old router's, and failing that custom commands, help pages
// and the unknown-command reply. A reaction: the collectors watching its message, then
// (for people's reactions in guilds) the features' reaction hooks.

import * as d from "discord-api-types/v10";
import { core, guildState } from "../bot";
import { features } from "./bot/features";
import { runMessageHooks, runReactionHooks } from "./bot/framework/events";
import { framework } from "./bot/framework/runtime";
import {
	parsePrefix,
	TextRegistry,
	type TextEntry,
	type TextMessage,
} from "./bot/framework/text";
import { collectors } from "./collectors";
import { globalConfig } from "./config";
import Database from "./Database";
import { unknownCommandHandler } from "./events/unknownCommand";
import { reportError } from "./fancy/lib/report_error";
import Info from "./Info";
import { legacyMessage } from "./legacy";
import { ilt, logCommand, perr } from "./lib/errors";
import { log } from "./log";
import * as nr from "./NewRouter";
import {
	countEvent,
	countInvocation,
	countResult,
	type InvocationKind,
} from "./usage";

/** Bots and webhooks aren't answered, unless the config lists them as testers. */
function shouldIgnore(author: d.APIUser): boolean {
	return !!author.bot && !globalConfig.testing.users.includes(author.id);
}

/** What a text command gets: the message, and the old code's Info built on first use. */
type Incoming = {
	text: TextMessage;
	prefix: string;
	info(): Promise<Info>;
};

function* textEntries(): Generator<[string, TextEntry<Incoming>]> {
	for (const [name, cmd] of framework.registry.text)
		yield [
			name,
			{
				name: cmd.name,
				run: (args, m) =>
					framework.runText(cmd, args, m.text, m.prefix),
			},
		];
	// until D1: the old router's commands, through an Info
	for (const [name, c] of Object.entries(nr.globalCommandNS))
		yield [
			name,
			{
				name: c.command,
				run: async (args, m) => c.handler(args, await m.info()),
			},
		];
}

let registry: TextRegistry<Incoming> | undefined;
/** Built on the first message: the old router takes registrations until the first tick. */
function textRegistry(): TextRegistry<Incoming> {
	return (registry ??= new TextRegistry(textEntries()));
}

/**
 * The newest message of each channel that has a message being dispatched, for
 * shouldAlert; an entry lives while any message of its channel is.
 */
const newest = new Map<string, { id: string; dispatching: number }>();

function snowflakeTime(id: string): number {
	return Number(BigInt(id) >> 22n) + 1420070400000;
}

function textMessageOf(raw: d.GatewayMessageCreateDispatchData): TextMessage {
	return {
		id: raw.id,
		channelId: raw.channel_id,
		guildId: raw.guild_id,
		authorId: raw.author.id,
		roles: raw.member?.roles ?? [],
		// discord.js's GuildMember.displayName
		displayName:
			raw.member?.nick ?? raw.author.global_name ?? raw.author.username,
		content: raw.content,
		attachments: raw.attachments.map((a) => ({
			url: a.url,
			filename: a.filename,
			contentType: a.content_type,
		})),
		shouldAlert: () => {
			const latest = newest.get(raw.channel_id);
			return (
				Date.now() - snowflakeTime(raw.id) > 3000 ||
				(latest !== undefined && latest.id !== raw.id)
			);
		},
	};
}

async function infoOf(
	raw: d.GatewayMessageCreateDispatchData,
	text: TextMessage,
	prefix: string,
	received: number,
): Promise<Info> {
	const msg = await legacyMessage(raw);
	// bots never get messages from group DMs, the one channel type that isn't sendable
	if (!msg?.channel.isSendable())
		throw new Error("a message in a channel discord.js doesn't know");
	return new Info(
		{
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
		},
		{
			startTime: received,
			infoPerSecond: -1,
			raw_message: msg,
			prefix,
			shouldAlert: () => text.shouldAlert(),
		},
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

async function onMessage(raw: d.GatewayMessageCreateDispatchData) {
	const received = Date.now();
	const ignored = shouldIgnore(raw.author);
	await runMessageHooks(
		features,
		raw,
		ignored,
		framework.eventCtx(raw.guild_id),
	);
	if (ignored) return;

	const guildId = raw.guild_id;
	const guildPrefix = guildId
		? await new Database(guildId).getPrefix()
		: undefined;
	const parsed = parsePrefix(raw.content, {
		botUserId: guildState.botUserId,
		guildPrefix,
	});
	if (!parsed?.commandText) return;
	const { commandText, kind } = parsed;

	const text = textMessageOf(raw);
	const prefix = guildPrefix ?? "";
	let info: Promise<Info> | undefined;
	const incoming: Incoming = {
		text,
		prefix,
		info: () => (info ??= infoOf(raw, text, prefix, received)),
	};

	const found = textRegistry().match(commandText);
	if (found) {
		logCommand(guildId, raw.channel_id, raw.author.id, found.name);
		// counted under the command's own name, so aliases (rw → randomword) add up
		const name = found.entry.name;
		countTextCommand(kind, name, guildId);
		try {
			const result = await found.entry.run(found.args, incoming);
			countResult(kind, name, result, guildId);
		} catch (e) {
			log.error("command handler failed", { err: e });
		}
		return;
	}

	logCommand(guildId, raw.channel_id, raw.author.id, "unknown");
	// custom commands (a feature's text fallback), then help pages and the unknown reply
	const answered = await framework.runTextFallback(commandText, text);
	if (answered) {
		countTextCommand(kind, answered.name, guildId);
		countResult(kind, answered.name, answered.result, guildId);
		return;
	}
	const res = await ilt(
		unknownCommandHandler(commandText, await incoming.info()),
		"command handler",
	);
	if (res.error) nr.reportError(res.error, await incoming.info());
	// counted once it is known which of these it was (never the name typed)
	const name = res.result ?? "unknown";
	countTextCommand(kind, name, guildId);
	countResult(kind, name, res.error ? "error" : "ok", guildId);
}

core.on(d.GatewayDispatchEvents.MessageCreate, ({ data }) => {
	collectors.messageCreated(data);
	const latest = newest.get(data.channel_id);
	if (latest) {
		latest.id = data.id;
		latest.dispatching++;
	} else newest.set(data.channel_id, { id: data.id, dispatching: 1 });
	onMessage(data)
		.catch((e) =>
			reportError(data.guild_id ?? "0", "MessageCreate", e, {
				channel_id: data.channel_id,
				message_id: data.id,
			}),
		)
		.finally(() => {
			const entry = newest.get(data.channel_id);
			if (entry && --entry.dispatching === 0)
				newest.delete(data.channel_id);
		});
});

core.on(d.GatewayDispatchEvents.MessageReactionAdd, ({ data }) => {
	collectors.reactionAdded(data);
	// people's reactions in guilds (the bot's own and other bots' aren't)
	if (!data.guild_id || data.member?.user.bot) return;
	perr(
		runReactionHooks(
			features,
			data,
			framework.backgroundCtx(data.guild_id),
		),
		"handle reactions",
	);
});
