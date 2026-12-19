// Channels: fetch, edit, delete, create in a guild, and DM channels.

import type { FakeDiscord } from "../../fake-discord.ts";
import { channelToApi, Perm as P, pickChannelExtras } from "../world.ts";
import { ChannelType } from "discord-api-types/v10";
import { DiscordError, type SentJson } from "../protocol.ts";
import { checkMessageBody } from "../checks.ts";
import { memberUserOr404 } from "./users.ts";

export function channelRoutes(fake: FakeDiscord): void {
	// channels
	fake.route("GET /channels/:channel", ({ params }) => {
		const channel = fake.channelOr404(params.channel);
		return { status: 200, body: channelToApi(channel) };
	});
	fake.route("PATCH /channels/:channel", ({ params, body }) => {
		const channel = fake.channelOr404(params.channel);
		fake.requirePerm(channel, P.ManageChannels);
		if (body.name !== undefined) channel.name = body.name;
		if (body.rate_limit_per_user !== undefined)
			channel.rate_limit_per_user = body.rate_limit_per_user;
		if (body.topic !== undefined) channel.topic = body.topic;
		if (body.parent_id !== undefined) channel.parent_id = body.parent_id;
		if (body.permission_overwrites !== undefined) {
			channel.permission_overwrites = overwritesFrom(
				body.permission_overwrites,
			);
		}
		const api = {
			...channelToApi(channel),
			...pickChannelExtras(channel),
		};
		fake.dispatchSoon("CHANNEL_UPDATE", api);
		return { status: 200, body: api };
	});
	fake.route("DELETE /channels/:channel", ({ params }) => {
		const channel = fake.channelOr404(params.channel);
		fake.requirePerm(channel, P.ManageChannels);
		fake.channels.delete(channel.id);
		const guild = fake.guilds.get(channel.guild_id);
		if (guild) guild.channels.splice(guild.channels.indexOf(channel), 1);
		const api = channelToApi(channel);
		fake.dispatchSoon("CHANNEL_DELETE", api);
		return { status: 200, body: api };
	});
	fake.route("POST /guilds/:guild/channels", ({ params, body }) => {
		const guild = fake.guildOr404(params.guild);
		const botPerms = guild.permissionsFor(fake.botUser.id);
		if (!(botPerms & P.ManageChannels))
			throw new DiscordError(403, 50013, "Missing Permissions");
		// like Discord: overwrites may only allow or deny what the bot itself has
		if (!(botPerms & P.Administrator))
			for (const o of body.permission_overwrites ?? [])
				if ((BigInt(o.allow ?? 0) | BigInt(o.deny ?? 0)) & ~botPerms)
					throw new DiscordError(403, 50013, "Missing Permissions");
		if (
			body.parent_id &&
			guild.channels.filter((c) => c.parent_id === body.parent_id)
				.length >= 50
		)
			throw new DiscordError(400, 50035, "Invalid Form Body");
		const channel = guild.addChannel(body.name, {
			type: body.type ?? 0,
			overwrites: overwritesFrom(body.permission_overwrites ?? []),
			parent_id: body.parent_id ?? undefined,
			topic: body.topic ?? undefined,
		});
		return {
			status: 201,
			body: {
				...channelToApi(channel),
				...pickChannelExtras(channel),
			},
		};
	});

	// a post in a forum channel: a thread with its first message
	fake.route("POST /channels/:channel/threads", ({ params, body }) => {
		const forum = fake.channelOr404(params.channel);
		if (forum.type !== ChannelType.GuildForum)
			throw new DiscordError(
				400,
				50024,
				"Cannot execute action on this channel type",
			);
		fake.requirePerm(forum, P.ViewChannel | P.SendMessages);
		checkMessageBody(body?.message);
		const guild = fake.guildOr404(forum.guild_id);
		const thread = guild.addChannel(body.name, {
			type: ChannelType.PublicThread,
			parent_id: forum.id,
		});
		const starter = fake.createMessage(
			thread,
			fake.botUser,
			body.message?.content ?? "",
			{
				embeds: body.message?.embeds ?? [],
				components: body.message?.components ?? [],
				attachments: [],
				flags: (body.message?.flags ?? 0) & (1 << 15),
			},
		);
		if (body.message?.allowed_mentions)
			fake.allowedMentions.set(starter.id, body.message.allowed_mentions);
		fake.dispatchSoon("MESSAGE_CREATE", {
			...fake.messageToApi(starter),
			channel_type: thread.type,
		});
		return {
			status: 201,
			body: { ...channelToApi(thread), ...pickChannelExtras(thread) },
		};
	});

	// DMs
	fake.route("POST /users/@me/channels", ({ body }) => {
		const user = memberUserOr404(fake, body.recipient_id);
		const ch = fake.dmChannelFor(user);
		return {
			status: 200,
			body: {
				id: ch.id,
				type: 1,
				last_message_id: ch.last_message_id,
				recipients: [user],
			},
		};
	});
}

/** Permission overwrites as a request sends them (bits as strings), as the fake keeps them. */
function overwritesFrom(sent: SentJson[]) {
	return sent.map((o) => ({
		id: o.id,
		type: Number(o.type) as 0 | 1,
		allow: BigInt(o.allow ?? 0),
		deny: BigInt(o.deny ?? 0),
	}));
}
