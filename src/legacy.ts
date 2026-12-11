// discord.js structures built from @discordjs/core's raw payloads, for the code that still
// takes them: old router commands (through Info). Goes away with discord.js's Client (D2).
//
// Nothing here calls Discord.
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
