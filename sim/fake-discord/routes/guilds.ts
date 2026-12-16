// Guilds: the guild itself, members, roles, bans and the guild's emojis.

import type { FakeDiscord } from "../../fake-discord.ts";
import { emojiToApi, memberToApi, Perm as P } from "../world.ts";
import { DiscordError, type RouteParams } from "../protocol.ts";

export function guildRoutes(fake: FakeDiscord): void {
	guildRoute(fake);
	memberRoutes(fake);
	emojiRoutes(fake);
}

/** The guild itself. */
function guildRoute(fake: FakeDiscord): void {
	// a guild the bot isn't in: 403 Missing Access (10004 Unknown Guild once it's deleted)
	fake.route("GET /guilds/:guild", ({ params }) => {
		const guild = fake.guildOr404(params.guild);
		if (!guild.members.has(fake.botUser.id))
			throw new DiscordError(403, 50001, "Missing Access");
		const {
			members: _m,
			channels: _c,
			threads: _t,
			presences: _p,
			voice_states: _v,
			joined_at: _j,
			large: _l,
			member_count: _n,
			unavailable: _u,
			stage_instances: _s,
			guild_scheduled_events: _e,
			...api
		} = guild.toGatewayPayload() as Record<string, unknown>;
		return { status: 200, body: api };
	});
}

/** Members, their roles, role member counts and bans. */
function memberRoutes(fake: FakeDiscord): void {
	fake.route("GET /guilds/:guild/roles/member-counts", ({ params }) => {
		const guild = fake.guildOr404(params.guild);
		const counts: Record<string, number> = {};
		for (const r of guild.roles)
			if (r.id !== guild.id)
				counts[r.id] = [...guild.members.values()].filter((m) =>
					m.roles.includes(r.id),
				).length;
		return { status: 200, body: counts };
	});
	fake.route("GET /guilds/:guild/members/:user", ({ params }) => {
		const guild = fake.guildOr404(params.guild);
		const m = guild.members.get(params.user);
		if (!m) throw new DiscordError(404, 10007, "Unknown Member");
		return { status: 200, body: memberToApi(m) };
	});
	const roleChange =
		(add: boolean) =>
		({
			params,
		}: {
			params: RouteParams<"/guilds/:guild/members/:user/roles/:role">;
		}) => {
			const guild = fake.guildOr404(params.guild);
			const m = guild.members.get(params.user);
			if (!m) throw new DiscordError(404, 10007, "Unknown Member");
			const role = guild.roles.find((r) => r.id === params.role);
			if (!role) throw new DiscordError(404, 10011, "Unknown Role");
			if (!(guild.permissionsFor(fake.botUser.id) & P.ManageRoles))
				throw new DiscordError(403, 50013, "Missing Permissions");
			if (role.position >= guild.highestRolePosition(fake.botUser.id))
				throw new DiscordError(403, 50013, "Missing Permissions");
			m.roles = m.roles.filter((r) => r !== role.id);
			if (add) m.roles.push(role.id);
			fake.dispatchSoon("GUILD_MEMBER_UPDATE", {
				guild_id: guild.id,
				...memberToApi(m),
			});
			return { status: 204 };
		};
	fake.route(
		"PUT /guilds/:guild/members/:user/roles/:role",
		roleChange(true),
	);
	fake.route(
		"DELETE /guilds/:guild/members/:user/roles/:role",
		roleChange(false),
	);
	fake.route("PUT /guilds/:guild/bans/:user", ({ params }) => {
		const guild = fake.guildOr404(params.guild);
		if (!(guild.permissionsFor(fake.botUser.id) & P.BanMembers))
			throw new DiscordError(403, 50013, "Missing Permissions");
		const m = guild.members.get(params.user);
		guild.bans.add(params.user);
		if (m) {
			guild.members.delete(params.user);
			fake.dispatchSoon("GUILD_MEMBER_REMOVE", {
				guild_id: guild.id,
				user: m.user,
			});
		}
		return { status: 204 };
	});
	fake.route("DELETE /guilds/:guild/bans/:user", ({ params }) => {
		const guild = fake.guildOr404(params.guild);
		if (!(guild.permissionsFor(fake.botUser.id) & P.BanMembers))
			throw new DiscordError(403, 50013, "Missing Permissions");
		if (!guild.bans.delete(params.user))
			throw new DiscordError(404, 10026, "Unknown Ban");
		return { status: 204 };
	});
}

/** One custom emoji of a guild (the emoji commands). */
function emojiRoutes(fake: FakeDiscord): void {
	fake.route("GET /guilds/:guild/emojis/:emoji", ({ params }) => {
		const guild = fake.guildOr404(params.guild);
		const emoji = guild.emojis.find((e) => e.id === params.emoji);
		if (!emoji) throw new DiscordError(404, 10014, "Unknown Emoji");
		return { status: 200, body: emojiToApi(emoji) };
	});

	// settings: emoji role restrictions (emoji restrict/unrestrict)
	fake.route("PATCH /guilds/:guild/emojis/:emoji", ({ params, body }) => {
		const guild = fake.guildOr404(params.guild);
		const emoji = guild.emojis.find((e) => e.id === params.emoji);
		if (!emoji) throw new DiscordError(404, 10014, "Unknown Emoji");
		if (!(guild.permissionsFor(fake.botUser.id) & P.ManageGuildExpressions))
			throw new DiscordError(403, 50013, "Missing Permissions");
		if (body.name !== undefined) emoji.name = body.name;
		if (body.roles !== undefined) emoji.roles = [...body.roles];
		setImmediate(() => fake.sendEmojis(guild));
		return { status: 200, body: emojiToApi(emoji) };
	});
}
