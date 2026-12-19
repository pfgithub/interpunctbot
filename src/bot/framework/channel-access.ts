// What a command needs of the channel it runs in. Its answer is the interaction's response
// (or a followup), which Discord delivers whatever the bot's permissions in the channel, or
// whether it is in the server at all; only what the bot does in the channel itself (posting
// its own messages, reading, editing or reacting to messages there, collecting the
// messages sent there) needs it to see the channel, and to send there for a post.
//
// So the ctx's Discord calls on its own channel are checked as they're made: where guild
// state says the bot can't see (or send in) the channel, the call is refused with a text
// that says so, in place of Discord's refusal, which would be reported as an error; code
// that handles a refused call itself (refusedForPermission) still does. Unknown
// permissions (a channel the bot doesn't know, a DM) count as allowed: Discord decides.

import {
	ChannelType,
	PermissionFlagsBits as P,
	RESTJSONErrorCodes,
} from "discord-api-types/v10";
import { hasPermissions } from "../../lib/permissions";
import type { ChannelId } from "../../lib/snowflake";
import type { Collect, DiscordFacade, GuildLookup } from "./context";
import { UserError } from "./errors";
import type { Catalog } from "./i18n";
import type { Text } from "./markup";

const THREADS: ReadonlySet<ChannelType> = new Set([
	ChannelType.PublicThread,
	ChannelType.PrivateThread,
	ChannelType.AnnouncementThread,
]);

/**
 * A refused call: what the member is told, and Discord's code for the refusal it stands in
 * for, so code that handles a refused call (refusedForPermission) handles this one too.
 */
class ChannelRefused extends UserError {
	constructor(
		text: Text,
		readonly code:
			| RESTJSONErrorCodes.MissingAccess
			| RESTJSONErrorCodes.MissingPermissions,
	) {
		super(text);
	}
}

/** What the bot does in the channel: reads or changes what's there, or posts its own message. */
type Need = "see" | "send";

/** Why the bot can't do `need` in `channelId`, as guild state has it; undefined if it can (or isn't known). */
function refusal(
	guilds: GuildLookup,
	channelId: ChannelId,
	need: Need,
	t: Catalog,
): ChannelRefused | undefined {
	const perms = guilds.botPermissionsFor(channelId);
	const texts = t.framework.requires;
	if (hasPermissions(perms, P.ViewChannel) === false)
		return new ChannelRefused(
			need === "send"
				? texts.cantSendThisChannel
				: texts.cantSeeThisChannel,
			RESTJSONErrorCodes.MissingAccess,
		);
	if (need === "see") return undefined;
	const type = guilds.channel(channelId)?.type;
	const send =
		type !== undefined && THREADS.has(type)
			? P.SendMessagesInThreads
			: P.SendMessages;
	if (hasPermissions(perms, send) === false)
		return new ChannelRefused(
			texts.cantSendThisChannel,
			RESTJSONErrorCodes.MissingPermissions,
		);
	return undefined;
}

/**
 * `discord`, with its calls on `channelId` (the ctx's channel) refused before they're made
 * when the bot can't see the channel, or can't send in it for `send`. Typing is cosmetic: it
 * is skipped there instead.
 */
export function guardChannel(
	discord: DiscordFacade,
	guilds: GuildLookup,
	channelId: ChannelId,
	t: () => Catalog,
): DiscordFacade {
	const check = (id: ChannelId, need: Need) => {
		if (id !== channelId) return;
		const refused = refusal(guilds, id, need, t());
		if (refused) throw refused;
	};
	const guarded: Partial<DiscordFacade> = {
		send: async (id, view, opts) => {
			check(id, "send");
			return await discord.send(id, view, opts);
		},
		edit: async (id, messageId, view) => {
			check(id, "see");
			return await discord.edit(id, messageId, view);
		},
		editText: async (id, messageId, text) => {
			check(id, "see");
			return await discord.editText(id, messageId, text);
		},
		fetchMessage: async (id, messageId) => {
			check(id, "see");
			return await discord.fetchMessage(id, messageId);
		},
		react: async (id, messageId, emoji) => {
			check(id, "see");
			return await discord.react(id, messageId, emoji);
		},
		unreact: async (id, messageId, emoji) => {
			check(id, "see");
			return await discord.unreact(id, messageId, emoji);
		},
		typing: async (id) => {
			if (id === channelId && refusal(guilds, id, "send", t())) return;
			return await discord.typing(id);
		},
		messages: async (id, limit, before) => {
			check(id, "see");
			return await discord.messages(id, limit, before);
		},
		deleteMessages: async (id, messageIds) => {
			check(id, "see");
			return await discord.deleteMessages(id, messageIds);
		},
		setSlowmode: async (id, seconds, reason) => {
			check(id, "see");
			return await discord.setSlowmode(id, seconds, reason);
		},
		reactionUsers: async (id, messageId, emoji, limit) => {
			check(id, "see");
			return await discord.reactionUsers(id, messageId, emoji, limit);
		},
		removeReaction: async (id, messageId, emoji, userId) => {
			check(id, "see");
			return await discord.removeReaction(id, messageId, emoji, userId);
		},
	};
	// the other calls are the facade's own
	return Object.assign(Object.create(discord) as DiscordFacade, guarded);
}

/**
 * `collect`, refusing to collect the messages sent in `channelId` when the bot can't see it
 * (Discord wouldn't deliver them, and the collector would wait for nothing).
 */
export function guardCollect(
	collect: Collect,
	guilds: GuildLookup,
	channelId: ChannelId,
	t: () => Catalog,
): Collect {
	return {
		reactions: (messageId, opts) => collect.reactions(messageId, opts),
		messages: (opts) => {
			const refused = refusal(guilds, channelId, "see", t());
			if (refused) throw refused;
			return collect.messages(opts);
		},
	};
}
