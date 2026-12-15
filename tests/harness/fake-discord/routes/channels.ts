// Channels: fetch, edit, delete, create in a guild, and DM channels.

import type { FakeDiscord } from "../../fake-discord";
import { channelToApi, Perm as P, pickChannelExtras } from "../world.ts";
import { DiscordError } from "../protocol.ts";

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
			(channel as any).rate_limit_per_user = body.rate_limit_per_user;
		if (body.topic !== undefined) (channel as any).topic = body.topic;
		if (body.parent_id !== undefined)
			(channel as any).parent_id = body.parent_id;
		if (body.permission_overwrites !== undefined) {
			channel.permission_overwrites = body.permission_overwrites.map(
				(o: any) => ({
					id: o.id,
					type: Number(o.type) as 0 | 1,
					allow: BigInt(o.allow ?? 0),
					deny: BigInt(o.deny ?? 0),
				}),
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
			guild.channels.filter(
				(c) => (c as any).parent_id === body.parent_id,
			).length >= 50
		)
			throw new DiscordError(400, 50035, "Invalid Form Body");
		const channel = guild.addChannel(body.name, {
			type: body.type ?? 0,
			overwrites: (body.permission_overwrites ?? []).map((o: any) => ({
				id: o.id,
				type: Number(o.type) as 0 | 1,
				allow: BigInt(o.allow ?? 0),
				deny: BigInt(o.deny ?? 0),
			})),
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

	// DMs
	fake.route("POST /users/@me/channels", ({ body }) => {
		const user = [...fake.guilds.values()]
			.map((g) => g.members.get(body.recipient_id)?.user)
			.find(Boolean);
		if (!user) throw new DiscordError(404, 10013, "Unknown User");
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
