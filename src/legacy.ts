// discord.js structures built from @discordjs/core's raw payloads, for the code that still
// takes them: old router commands (through Info) and the hooks of features that aren't
// ported yet (src/bot/features/unported.ts). Goes away with discord.js's Client (D2).
//
// Nothing here calls Discord: a reaction's message is a partial built from the payload
// (its author from message_author_id), not fetched.
//
// core's events arrive just before discord.js applies the same packet to its caches
// (src/transport/core.ts); these wait for that (it happens synchronously after the event,
// or once the client is ready for packets queued before), so the channel, the author and
// the member are cached as discord.js would have them.

import { once } from "node:events";
import * as Discord from "discord.js";
import type * as d from "discord-api-types/v10";
import client from "../bot";

let ready: Promise<unknown> | undefined;
async function caughtUp(): Promise<void> {
	if (!client.isReady())
		await (ready ??= once(client, Discord.Events.ClientReady));
	await Promise.resolve();
}

/** discord.js builds a structure from a payload with a manager's `_add` (not in its types). */
function add<T>(manager: object, ...args: unknown[]): T {
	return (manager as { _add(...args: unknown[]): T })._add(...args);
}

function channelOf(
	channelId: string,
	guildId: string | undefined,
	author: d.APIUser | undefined,
): Discord.TextBasedChannel | undefined {
	const channel =
		client.channels.cache.get(channelId) ??
		// a DM channel discord.js hasn't seen yet, made as it makes one (Partials.Channel)
		(!guildId && author
			? add<Discord.Channel>(client.channels, {
					id: channelId,
					type: Discord.ChannelType.DM,
					recipients: [author],
				})
			: undefined);
	return channel?.isTextBased() ? channel : undefined;
}

const messages = new WeakMap<object, Promise<Discord.Message | undefined>>();

/**
 * The message as a discord.js Message (built once per payload; not added to the message
 * cache, which keeps only the bot's own). Undefined in a channel discord.js doesn't know.
 */
export function legacyMessage(
	raw: d.GatewayMessageCreateDispatchData,
): Promise<Discord.Message | undefined> {
	let msg = messages.get(raw);
	if (!msg) {
		msg = (async () => {
			await caughtUp();
			const channel = channelOf(raw.channel_id, raw.guild_id, raw.author);
			return (
				channel && add<Discord.Message>(channel.messages, raw, false)
			);
		})();
		messages.set(raw, msg);
	}
	return msg;
}

type LegacyReaction = { reaction: Discord.MessageReaction; user: Discord.User };
const reactions = new WeakMap<object, Promise<LegacyReaction | undefined>>();

/**
 * The reaction and who added it, as discord.js structures (built once per payload). The
 * message is `message` if given, the cached one if discord.js keeps it (the bot's own), or
 * a partial with the author from the payload.
 */
export function legacyReaction(
	raw: d.GatewayMessageReactionAddDispatchData,
	message?: Discord.Message,
): Promise<LegacyReaction | undefined> {
	const key = message ? undefined : raw;
	let r = key && reactions.get(key);
	if (!r) {
		r = (async () => {
			await caughtUp();
			const channel = channelOf(raw.channel_id, raw.guild_id, undefined);
			if (!channel) return undefined;
			const guild = raw.guild_id
				? client.guilds.cache.get(raw.guild_id)
				: undefined;
			if (raw.member && guild)
				add<Discord.GuildMember>(guild.members, raw.member);
			const user =
				client.users.cache.get(raw.user_id) ??
				add<Discord.User>(
					client.users,
					raw.member?.user ?? { id: raw.user_id },
				);
			const msg =
				message ??
				channel.messages.cache.get(raw.message_id) ??
				add<Discord.Message>(
					channel.messages,
					{
						id: raw.message_id,
						channel_id: raw.channel_id,
						guild_id: raw.guild_id,
						...(raw.message_author_id
							? { author: { id: raw.message_author_id } }
							: {}),
					},
					false,
				);
			const reaction =
				msg.reactions.cache.get(raw.emoji.id ?? raw.emoji.name ?? "") ??
				add<Discord.MessageReaction>(msg.reactions, {
					emoji: raw.emoji,
					count: msg.partial ? null : 0,
					me: user.id === client.user?.id,
				});
			// discord.js has already counted the user on a message it keeps
			if (!reaction.users.cache.has(user.id))
				(
					reaction as unknown as { _add(user: Discord.User): void }
				)._add(user);
			return { reaction, user };
		})();
		if (key) reactions.set(key, r);
	}
	return r;
}
