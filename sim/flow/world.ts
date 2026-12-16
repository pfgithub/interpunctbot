// Building a flow's world (format.ts, World) in a fake Discord: the guild, its roles,
// members, channels, emojis and earlier messages; and the channels and permission
// overwrites steps add later.

import { ChannelType, OverwriteType } from "discord-api-types/v10";
import { ALL_PERMISSIONS, Perm, type FakeChannel } from "../fake-discord.ts";
import type { World, WorldChannel, WorldOverwrite } from "./format.ts";
import type { FlowSession } from "./runner.ts";

/** What building a world fills in and reads of the session. */
type Session = Pick<
	FlowSession,
	| "discord"
	| "world"
	| "guild"
	| "users"
	| "roles"
	| "emojis"
	| "current"
	| "user"
	| "role"
	| "channel"
	| "expand"
>;

/**
 * The world when a flow doesn't set one: an owner, an admin and a member in #general. Its
 * parts also stand in for the ones a flow's world leaves out.
 */
export const DEFAULT_WORLD: World &
	Required<Pick<World, "guild" | "roles" | "channels" | "users">> = {
	guild: "Demo server",
	roles: [{ name: "Admin", permissions: ["Administrator"] }],
	channels: [{ name: "general" }],
	users: [
		{ name: "owner", owner: true },
		{ name: "admin", roles: ["Admin"] },
		{ name: "member" },
	],
};

const CHANNEL_TYPES = {
	text: ChannelType.GuildText,
	category: ChannelType.GuildCategory,
	announcement: ChannelType.GuildAnnouncement,
} as const;

const PERMS = new Map(Object.entries(Perm));
function permissions(names: string[] = [], what: string): bigint {
	let p = 0n;
	for (const n of names) {
		const bit = PERMS.get(n);
		if (bit === undefined)
			throw new Error(`${what}: unknown permission ${n}`);
		p |= bit;
	}
	return p;
}

/**
 * Builds the session's world in its fake Discord (not delivered to the bot yet), and makes
 * its first non-owner user in its first channel the next step's defaults.
 */
export function buildWorld(s: Session): void {
	const d = s.discord;
	const w = s.world;
	const users = w.users ?? DEFAULT_WORLD.users;
	const ownerSpec = users.find((u) => u.owner) ?? users[0];
	if (!ownerSpec) throw new Error("world: no users");
	const owner = d.createUser(ownerSpec.name);
	s.guild = d.createGuild({
		name: w.guild ?? DEFAULT_WORLD.guild,
		owner,
		botPermissions:
			w.botPermissions === undefined || w.botPermissions === "all"
				? ALL_PERMISSIONS & ~Perm.Administrator
				: permissions(w.botPermissions, "botPermissions"),
	});
	const g = s.guild;
	for (const r of w.roles ?? DEFAULT_WORLD.roles) {
		const role = g.addRole(
			r.name,
			permissions(r.permissions, `role ${r.name}`),
		);
		if (r.mentionable) g.setRoleMentionable(role, true);
		s.roles.set(r.name, role);
	}
	if (w.botRoleOnTop) {
		g.botRole.position = Math.max(...g.roles.map((r) => r.position)) + 1;
	}
	for (const u of users) {
		const user = u === ownerSpec ? owner : d.createUser(u.name);
		s.users.set(u.name, user);
		g.addMember(
			user,
			(u.roles ?? []).map((name) => s.role(name)),
		);
	}
	const channels = w.channels ?? DEFAULT_WORLD.channels;
	// categories first, so channels can be put in them
	const ordered = [
		...channels.filter((c) => c.type === "category"),
		...channels.filter((c) => c.type !== "category"),
	];
	for (const c of ordered) addChannel(s, c);
	if (w.systemChannel) g.systemChannelId = s.channel(w.systemChannel).id;
	for (const e of w.emojis ?? []) s.emojis.set(e, d.addEmoji(g, e));
	for (const [url, body] of Object.entries(w.external ?? {}))
		d.external.set(
			url,
			typeof body === "string"
				? { status: 200, contentType: "text/plain", body }
				: {
						status: 200,
						contentType: "application/json",
						body: JSON.stringify(body),
					},
		);
	for (const m of w.messages ?? [])
		d.existingMessage(
			s.channel(m.in),
			m.from === "@bot" ? d.botUser : s.user(m.from),
			s.expand(m.content),
			m.components ? { components: m.components } : {},
		);
	s.current = {
		as: users.find((u) => !u.owner)?.name ?? ownerSpec.name,
		in: channels.find((c) => c.type !== "category")?.name ?? "",
	};
}

/** Adds a world channel (after delivery, a channel someone made: CHANNEL_CREATE). */
export function addChannel(s: Session, c: WorldChannel): FakeChannel {
	return s.guild.addChannel(c.name, {
		type: CHANNEL_TYPES[c.type ?? "text"],
		...(c.parent ? { parent_id: s.channel(c.parent).id } : {}),
		...(c.topic ? { topic: c.topic } : {}),
		overwrites: toOverwrites(s, c.overwrites, `#${c.name}`),
	});
}

export function toOverwrites(
	s: Session,
	list: WorldOverwrite[] = [],
	what: string,
) {
	return list.map((o) => ({
		...overwriteTarget(s, o.for),
		allow: permissions(o.allow, what),
		deny: permissions(o.deny, what),
	}));
}

function overwriteTarget(
	s: Session,
	name: string,
): { id: string; type: OverwriteType } {
	const role = OverwriteType.Role;
	if (name === "@everyone") return { id: s.guild.id, type: role };
	if (name === "@bot") return { id: s.guild.botRole.id, type: role };
	if (s.roles.has(name)) return { id: s.role(name).id, type: role };
	return { id: s.user(name).id, type: OverwriteType.Member };
}
