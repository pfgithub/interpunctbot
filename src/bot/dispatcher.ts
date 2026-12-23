// Messages and reactions, on @discordjs/core (plans/framework.md 2.10, 2.11).
//
// A message: the collectors watching its channel, then every feature's message hook, then
// (unless it is from a bot) the prefix, the longest command name over the framework's text
// commands, and failing that custom commands, help pages and the unknown-command reply.
// A reaction: the collectors watching its message, then (for people's reactions in
// guilds) the features' reaction hooks.

import * as d from "discord-api-types/v10";
import type { Bot } from "./app";
import type { Framework } from "./framework/framework";
import {
	parsePrefix,
	TextRegistry,
	type TextEntry,
	type TextMessage,
} from "./framework/text";
import type { MessageId } from "../lib/snowflake";
import { globalConfig } from "../config";
import { guildSettings } from "./framework/guild-settings";
import { mentionReply, unknownCommandFallbacks } from "./features/help";
import { reportError } from "../observability/report-error";
import { runInBackground } from "../observability/background";
import { logCommand } from "./framework/command-log";
import { snowflakeTime } from "../lib/snowflake";
import { branded } from "./framework/payloads";
import type {
	InvocationKind,
	UsageCounts,
} from "../observability/command-usage";
import { testEvent } from "../observability/test-events";
import { shownName } from "../lib/shown-name";

/** Bots and webhooks aren't answered, unless the config lists them as testers. */
function shouldIgnore(author: d.APIUser): boolean {
	return !!author.bot && !globalConfig.testing.users.includes(author.id);
}

/** What a text command gets: the message and the guild's prefix ("" in DMs). */
type Incoming = { text: TextMessage; prefix: string };

function* textEntries(
	framework: Framework,
): Generator<[string, TextEntry<Incoming>]> {
	for (const [name, cmd] of framework.registry.text)
		yield [
			name,
			{
				name: cmd.name,
				run: (args, m) =>
					framework.runText(
						cmd,
						args,
						{ ...m.text, typedName: name },
						m.prefix,
					),
			},
		];
}

/** A reply this long after the command, or after a newer message, pings and reacts (TextMessage.shouldAlert). */
const LATE_REPLY_MS = 3000;

function textMessageOf(
	payload: d.GatewayMessageCreateDispatchData,
	newest: Newest,
): TextMessage {
	// its ids branded where they enter
	const raw = branded.message(payload);
	return {
		id: raw.id,
		channelId: raw.channel_id,
		guildId: raw.guild_id,
		authorId: raw.author.id,
		roles: raw.member?.roles ?? [],
		// Discord's display name: nickname, else global name, else username
		displayName: shownName({
			nick: raw.member?.nick,
			globalName: raw.author.global_name,
			username: raw.author.username,
		}),
		content: raw.content,
		// a reply (type 0), not a forward
		...(payload.message_reference?.message_id &&
		(payload.message_reference.type ?? d.MessageReferenceType.Default) ===
			d.MessageReferenceType.Default
			? {
					replyingTo: payload.message_reference
						.message_id as MessageId,
				}
			: {}),
		attachments: raw.attachments.map((a) => ({
			url: a.url,
			filename: a.filename,
			contentType: a.content_type,
			...(a.description === undefined
				? {}
				: { description: a.description }),
		})),
		shouldAlert: () => {
			const latest = newest.get(raw.channel_id);
			return (
				Date.now() - snowflakeTime(raw.id) > LATE_REPLY_MS ||
				(latest !== undefined && latest.id !== raw.id)
			);
		},
	};
}

function countTextCommand(
	usage: UsageCounts,
	kind: InvocationKind,
	name: string,
	guildId: string | undefined,
): void {
	usage.invocation(kind, name, guildId);
	// a prefix command in a guild is only seen with the Message Content intent
	// (mentions of the bot and DMs come with content anyway)
	if (guildId && (kind === "prefix_default" || kind === "prefix_custom")) {
		usage.event("message_content", "text_command", guildId);
	}
}

/**
 * The newest message of each channel that has a message being dispatched, for
 * shouldAlert; an entry lives while any message of its channel is.
 */
type Newest = Map<string, { id: string; dispatching: number }>;

/** What a message's handling needs from the bot: the framework, guild state and counters. */
type MessageDeps = {
	framework: Framework;
	guildState: Bot["guildState"];
	usage: UsageCounts;
	newest: Newest;
	/** the text commands by name, built on the first command */
	registry: () => TextRegistry<Incoming>;
};

/**
 * A message: the features' message hooks, then the command it is (by the server's prefix
 * or the bot's mention), or the text fallbacks (custom commands, help, the unknown reply).
 */
async function handleMessage(
	{ framework, guildState, usage, newest, registry }: MessageDeps,
	raw: d.GatewayMessageCreateDispatchData,
	ignored: boolean,
): Promise<void> {
	await framework.messageHooks(raw, ignored);
	if (ignored) return;

	const guildId = raw.guild_id;
	const guildPrefix = guildId
		? await guildSettings(guildId).loadPrefix()
		: undefined;
	const parsed = parsePrefix(raw.content, {
		botUserId: guildState.botUserId,
		guildPrefix,
	});
	if (!parsed) return;
	const { commandText, kind } = parsed;
	const text = textMessageOf(raw, newest);
	if (!commandText) {
		// only the bot's mention: say the prefix and where to start
		if (kind !== "mention") return;
		const answered = await framework.runTextFallback("", text, {
			after: [mentionReply],
			withoutFeatures: true,
		});
		if (answered) countTextCommand(usage, kind, answered.name, guildId);
		return;
	}

	const incoming: Incoming = { text, prefix: guildPrefix ?? "" };

	const found = registry().match(commandText);
	logCommand({
		guild: guildId,
		channel: raw.channel_id,
		user: raw.author.id,
		command: found?.name ?? "unknown",
	});
	if (found) {
		// counted under the command's own name, so aliases (rw → randomword) add up
		const name = found.entry.name;
		countTextCommand(usage, kind, name, guildId);
		try {
			const result = await found.entry.run(found.args, incoming);
			usage.result(kind, name, result, guildId);
		} catch (e) {
			// the command's own errors are answered and reported by the framework; this is
			// one that escaped it (its error answer couldn't be sent)
			usage.result(kind, name, "error", guildId);
			reportError(guildId, "text command", e, {
				channel_id: raw.channel_id,
				message_id: raw.id,
				user_id: raw.author.id,
				route: name,
			});
		}
		return;
	}

	// custom commands (a feature's text fallback), then help pages and the unknown reply,
	// counted once it is known which of these it was (never the name typed)
	const answered = await framework.runTextFallback(commandText, text, {
		after: unknownCommandFallbacks,
	});
	if (!answered) return;
	countTextCommand(usage, kind, answered.name, guildId);
	usage.result(kind, answered.name, answered.result, guildId);
}

/** Dispatch the gateway's messages and reactions to the collectors and the framework. */
export function listenForMessages({
	core,
	guildState,
	framework,
	collectors,
	usage,
}: Pick<
	Bot,
	"core" | "guildState" | "framework" | "collectors" | "usage"
>): void {
	/** Built on the first command. */
	let registry: TextRegistry<Incoming> | undefined;
	const deps: MessageDeps = {
		framework,
		guildState,
		usage,
		newest: new Map(),
		registry: () => (registry ??= new TextRegistry(textEntries(framework))),
	};
	const { newest } = deps;

	core.on(d.GatewayDispatchEvents.MessageCreate, ({ data }) => {
		collectors.messageCreated(data);
		const latest = newest.get(data.channel_id);
		if (latest) {
			latest.id = data.id;
			latest.dispatching++;
		} else newest.set(data.channel_id, { id: data.id, dispatching: 1 });
		const ignored = shouldIgnore(data.author);
		// beside the command (autodelete): never rejects
		const background = framework.backgroundMessageHooks(data, ignored);
		handleMessage(deps, data, ignored)
			.catch((e: unknown) =>
				reportError(data.guild_id, "MessageCreate", e, {
					channel_id: data.channel_id,
					message_id: data.id,
				}),
			)
			.finally(() => {
				const entry = newest.get(data.channel_id);
				if (entry && --entry.dispatching === 0)
					newest.delete(data.channel_id);
				void background.then(() =>
					testEvent({
						event: "messageHandled",
						channel: data.channel_id,
						message: data.id,
					}),
				);
			});
	});

	core.on(d.GatewayDispatchEvents.MessageReactionAdd, ({ data }) => {
		collectors.reactionAdded(data);
		// people's reactions in guilds (the bot's own and other bots' aren't)
		if (!data.guild_id || data.member?.user.bot) return;
		runInBackground(
			framework.reactionHooks(data, data.guild_id),
			"handle reactions",
		);
	});

	core.on(d.GatewayDispatchEvents.MessageReactionRemove, ({ data }) => {
		// in guilds; Discord doesn't say whether the remover is a bot (the hooks look the
		// reaction up by who took it off)
		if (!data.guild_id) return;
		runInBackground(
			framework.reactionRemoveHooks(data, data.guild_id),
			"handle reaction removals",
		);
	});
}
