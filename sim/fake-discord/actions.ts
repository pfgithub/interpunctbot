// What happens on Discord, done by someone other than the bot: users send, delete, pin and
// react to messages, webhooks post, channels are deleted, members leave, the bot is removed
// from a guild or Discord has an outage. Each changes the world and dispatches the gateway
// event Discord would. (Interactions are in interactions.ts.)

import {
	ButtonStyle,
	ComponentType,
	MessageType,
	ReactionType,
} from "discord-api-types/v10";
import { MAX_ROW_BUTTONS } from "../../src/bot/framework/limits.ts";
import type { FakeDiscord } from "../fake-discord.ts";
import {
	channelToApi,
	emojiToApi,
	memberToApi,
	snowflake,
	type FakeChannel,
	type FakeEmoji,
	type FakeGuild,
	type FakeMessage,
	type FakeUser,
} from "./world.ts";

export class Actions {
	constructor(private readonly fake: FakeDiscord) {}

	/** A guild member sends a message. Returns the message as stored. */
	userSends(
		channel: FakeChannel,
		user: FakeUser,
		content: string,
		extra: Partial<FakeMessage> = {},
	): FakeMessage {
		const msg = this.fake.createMessage(channel, user, content, extra);
		this.fake.dispatch("MESSAGE_CREATE", this.fake.messageCreateEvent(msg));
		return msg;
	}

	/** A message that already existed before the bot connected / joined: stored, no gateway event. */
	existingMessage(
		channel: FakeChannel,
		author: FakeUser,
		content: string,
		extra: Partial<FakeMessage> = {},
	): FakeMessage {
		return this.fake.createMessage(channel, author, content, extra);
	}

	/**
	 * A message the bot posted earlier (before a restart, or by an older version of the bot)
	 * with a button for each custom_id, a row full at a time: stored, no gateway event. For
	 * pressing buttons the bot's code no longer makes.
	 */
	botMessageWith(
		channel: FakeChannel,
		customIds: string[],
		content = "",
	): FakeMessage {
		const rows: unknown[] = [];
		for (let i = 0; i < customIds.length; i += MAX_ROW_BUTTONS)
			rows.push({
				type: ComponentType.ActionRow,
				components: customIds
					.slice(i, i + MAX_ROW_BUTTONS)
					.map((custom_id) => ({
						type: ComponentType.Button,
						style: ButtonStyle.Secondary,
						label: "button",
						custom_id,
					})),
			});
		return this.fake.createMessage(channel, this.fake.botUser, content, {
			components: rows,
		});
	}

	/** A webhook (PluralKit, crossposts, integrations…) sends a message: no member object. */
	webhookSends(
		channel: FakeChannel,
		name: string,
		content: string,
	): FakeMessage {
		const webhookId = snowflake();
		const author: FakeUser = {
			id: webhookId,
			username: name,
			discriminator: "0000",
			global_name: null,
			avatar: null,
			bot: true,
		};
		const msg = this.fake.createMessage(channel, author, content, {
			webhook_id: webhookId,
		});
		this.fake.dispatch("MESSAGE_CREATE", this.fake.messageCreateEvent(msg));
		return msg;
	}

	/** Someone (not the bot) deletes a message. */
	userDeletes(msg: FakeMessage): void {
		msg.deleted = true;
		this.fake.dispatch("MESSAGE_DELETE", {
			id: msg.id,
			channel_id: msg.channel_id,
			guild_id: msg.guild_id,
		});
	}

	/** A user pins a message: MESSAGE_UPDATE plus the "X pinned a message" system message. */
	userPins(msg: FakeMessage, by: FakeUser): FakeMessage {
		msg.pinned = true;
		this.fake.dispatch("MESSAGE_UPDATE", this.fake.messageToApi(msg));
		const channel = this.fake.channels.get(msg.channel_id)!;
		return this.fake.userSends(channel, by, "", {
			type: MessageType.ChannelPinnedMessage,
			message_reference: {
				message_id: msg.id,
				channel_id: msg.channel_id,
				guild_id: msg.guild_id,
			},
		});
	}

	/**
	 * A custom emoji added to the guild. Stored on the guild as `emojis`, which GUILD_CREATE
	 * carries; after delivery, the change is sent as GUILD_EMOJIS_UPDATE.
	 */
	addEmoji(
		guild: FakeGuild,
		name: string,
		opts: { animated?: boolean } = {},
	): FakeEmoji {
		const emoji: FakeEmoji = {
			id: snowflake(),
			name,
			roles: [],
			...(opts.animated ? { animated: true } : {}),
		};
		guild.emojis.push(emoji);
		this.fake.names.set(emoji.id, { kind: "emoji", name });
		this.fake.sendEmojis(guild);
		return emoji;
	}
	/** GUILD_EMOJIS_UPDATE with the guild's current emojis (no-op before delivery). */
	sendEmojis(guild: FakeGuild): void {
		if (!guild.delivered) return;
		this.fake.dispatch("GUILD_EMOJIS_UPDATE", {
			guild_id: guild.id,
			emojis: guild.emojis.map(emojiToApi),
		});
	}
	/**
	 * A user adds a reaction: stored on the message (so REST reaction reads see it), then
	 * MESSAGE_REACTION_ADD. `emoji` is a unicode string or a custom emoji from addEmoji().
	 */
	userReacts(
		msg: FakeMessage,
		user: FakeUser,
		emoji: string | { id: string; name: string; animated?: boolean },
	): void {
		const key =
			typeof emoji === "string" ? emoji : `${emoji.name}:${emoji.id}`;
		let r = msg.reactions.find((x) => x.emoji === key);
		if (!r) msg.reactions.push((r = { emoji: key, user_ids: [] }));
		if (!r.user_ids.includes(user.id)) r.user_ids.push(user.id);
		const guild = msg.guild_id
			? this.fake.guilds.get(msg.guild_id)
			: undefined;
		const member = guild?.members.get(user.id);
		this.fake.dispatch("MESSAGE_REACTION_ADD", {
			user_id: user.id,
			channel_id: msg.channel_id,
			message_id: msg.id,
			...(msg.guild_id ? { guild_id: msg.guild_id } : {}),
			...(member ? { member: memberToApi(member) } : {}),
			emoji:
				typeof emoji === "string"
					? { id: null, name: emoji }
					: {
							id: emoji.id,
							name: emoji.name,
							animated: emoji.animated ?? false,
						},
			message_author_id: msg.author.id,
			burst: false,
			type: ReactionType.Normal,
		});
	}

	/**
	 * A user takes their reaction off: taken off the message, then MESSAGE_REACTION_REMOVE
	 * (which, as Discord's, has no member).
	 */
	userUnreacts(
		msg: FakeMessage,
		user: FakeUser,
		emoji: string | { id: string; name: string; animated?: boolean },
	): void {
		const key =
			typeof emoji === "string" ? emoji : `${emoji.name}:${emoji.id}`;
		const r = msg.reactions.find((x) => x.emoji === key);
		if (r) r.user_ids = r.user_ids.filter((id) => id !== user.id);
		if (r && !r.user_ids.length)
			msg.reactions.splice(msg.reactions.indexOf(r), 1);
		this.fake.dispatch("MESSAGE_REACTION_REMOVE", {
			user_id: user.id,
			channel_id: msg.channel_id,
			message_id: msg.id,
			...(msg.guild_id ? { guild_id: msg.guild_id } : {}),
			emoji:
				typeof emoji === "string"
					? { id: null, name: emoji }
					: {
							id: emoji.id,
							name: emoji.name,
							animated: emoji.animated ?? false,
						},
			burst: false,
			type: ReactionType.Normal,
		});
	}

	/** Someone (not the bot) deletes a channel. */
	userDeletesChannel(channel: FakeChannel): void {
		this.fake.channels.delete(channel.id);
		const guild = this.fake.guilds.get(channel.guild_id);
		if (guild) guild.channels.splice(guild.channels.indexOf(channel), 1);
		this.fake.dispatch("CHANNEL_DELETE", channelToApi(channel));
	}

	/** A user leaves (or is kicked from) a guild: GUILD_MEMBER_REMOVE. */
	memberLeaves(guild: FakeGuild, user: FakeUser): void {
		guild.members.delete(user.id);
		this.fake.dispatch("GUILD_MEMBER_REMOVE", { guild_id: guild.id, user });
	}

	/** The bot is kicked from (or the owner deletes) a guild: GUILD_DELETE without `unavailable`. */
	botRemovedFromGuild(guild: FakeGuild): void {
		this.fake.guilds.delete(guild.id);
		this.fake.dispatch("GUILD_DELETE", { id: guild.id });
	}

	/**
	 * The bot is removed from a guild while its sessions can't see it, then every gateway
	 * connection drops: the shards reconnect, can't resume and identify afresh, and the new
	 * READY just lacks the guild (Discord replays nothing for a session it didn't resume).
	 */
	botRemovedDuringGap(guild: FakeGuild): void {
		this.fake.guilds.delete(guild.id);
		this.fake.dropGateway();
	}

	/** The bot is invited back to a guild it was removed from (botRemovedFromGuild): GUILD_CREATE. */
	botRejoinsGuild(guild: FakeGuild): void {
		this.fake.guilds.set(guild.id, guild);
		this.fake.dispatch("GUILD_CREATE", guild.toGatewayPayload());
	}

	/**
	 * Discord sends GUILD_DELETE (not unavailable) although the bot is still in the guild,
	 * e.g. a stale removal: REST still shows the bot as a member.
	 */
	spuriousGuildDelete(guild: FakeGuild): void {
		this.fake.dispatch("GUILD_DELETE", { id: guild.id });
	}

	/** A Discord outage makes a guild unavailable: GUILD_DELETE with `unavailable: true`. */
	guildOutage(guild: FakeGuild): void {
		guild.unavailable = true;
		this.fake.dispatch("GUILD_DELETE", { id: guild.id, unavailable: true });
	}
}
