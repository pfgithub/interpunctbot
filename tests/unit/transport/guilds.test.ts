// src/transport/guilds.ts: what GuildState keeps from the gateway events, fed by a stand-in
// for @discordjs/core's Client (only `on` is used).

import { describe, expect, it } from "vitest";
import { GuildState } from "../../../src/transport/guilds";
import type { Core } from "../../../src/transport/core";

/**
 * GuildState taking the test's literal ids: the bot brands ids where they enter (the
 * gateway events here), and the calls stand in for the code that passes them on.
 */
type LiteralIds<T> = {
	[K in keyof T]: T[K] extends (...args: infer A) => infer R
		? (
				...args: {
					[I in keyof A]: A[I] extends string
						? string
						: A[I] extends readonly string[]
							? readonly string[]
							: A[I];
				}
			) => R
		: T[K];
};
const withLiteralIds = (s: GuildState) =>
	s as unknown as LiteralIds<GuildState>;

function fakeCore() {
	const handlers = new Map<string, ((ev: unknown) => void)[]>();
	const core = {
		on(event: string, fn: (ev: unknown) => void) {
			handlers.set(event, [...(handlers.get(event) ?? []), fn]);
		},
	};
	const emit = (event: string, data: unknown, shardId = 0) => {
		for (const fn of handlers.get(event) ?? []) fn({ data, shardId });
	};
	return { core: core as unknown as Core, emit };
}

const role = (id: string, name: string, position: number) => ({
	id,
	name,
	position,
	permissions: "0",
	mentionable: false,
});

function setup() {
	const { core, emit } = fakeCore();
	const state = withLiteralIds(new GuildState(core));
	emit("READY", {
		user: { id: "100" },
		application: { id: "100" },
		guilds: [],
	});
	emit("GUILD_CREATE", {
		id: "1",
		name: "Guild",
		owner_id: "2",
		roles: [role("1", "@everyone", 0), role("10", "Mods", 1)],
		members: [{ user: { id: "100" }, roles: [] }],
		channels: [
			{ id: "20", type: 0, name: "general", topic: "hi" },
			{ id: "21", type: 2, name: "voice", topic: null },
			{ id: "22", type: 0, name: "in-category", parent_id: "23" },
			{ id: "23", type: 4, name: "CATEGORY" },
		],
		threads: [{ id: "30", type: 11, name: "thread", parent_id: "20" }],
	});
	return { state, emit };
}

describe("GuildState member counts", () => {
	it("starts from GUILD_CREATE's count and follows joins and leaves", () => {
		const { state, emit } = setup();
		expect(state.memberCount("1")).toBeUndefined();
		emit("GUILD_CREATE", {
			id: "2",
			name: "Other",
			owner_id: "2",
			member_count: 5,
			roles: [role("2", "@everyone", 0)],
		});
		expect(state.memberCount("2")).toBe(5);
		expect(state.size).toBe(2);
		expect(state.shardOf("2")).toBe(0);
		emit("GUILD_MEMBER_ADD", { guild_id: "2", user: { id: "7" } });
		emit("GUILD_MEMBER_ADD", { guild_id: "2", user: { id: "8" } });
		emit("GUILD_MEMBER_REMOVE", { guild_id: "2", user: { id: "7" } });
		expect(state.memberCount("2")).toBe(6);
		// a guild without a count stays unknown
		emit("GUILD_MEMBER_ADD", { guild_id: "1", user: { id: "7" } });
		expect(state.memberCount("1")).toBeUndefined();
	});
});

describe("GuildState total member count (ip!stats)", () => {
	it("sums every guild's count; an unavailable guild keeps its last count", () => {
		const { state, emit } = setup();
		// guild "1" has no count: it adds nothing
		expect(state.totalMemberCount()).toBe(0);
		emit("GUILD_CREATE", {
			id: "2",
			name: "Two",
			owner_id: "2",
			member_count: 5,
			roles: [role("2", "@everyone", 0)],
		});
		emit("GUILD_CREATE", {
			id: "3",
			name: "Three",
			owner_id: "2",
			member_count: 7,
			roles: [role("3", "@everyone", 0)],
		});
		emit("GUILD_MEMBER_ADD", { guild_id: "3", user: { id: "7" } });
		expect(state.totalMemberCount()).toBe(13);
		emit("GUILD_DELETE", { id: "3", unavailable: true });
		expect(state.totalMemberCount()).toBe(13);
		emit("GUILD_DELETE", { id: "2" });
		expect(state.totalMemberCount()).toBe(8);
		// a fresh READY lists "3" as unavailable: no count until its GUILD_CREATE
		emit("READY", {
			user: { id: "100" },
			application: { id: "100" },
			guilds: [{ id: "3", unavailable: true }],
		});
		expect(state.totalMemberCount()).toBe(0);
	});
});

describe("GuildState names and topics", () => {
	it("keeps guild, role and channel names, topics and the bot's id", () => {
		const { state } = setup();
		expect(state.botUserId).toBe("100");
		expect(state.guildName("1")).toBe("Guild");
		expect(state.role("1", "10")).toEqual({
			id: "10",
			name: "Mods",
			position: 1,
			permissions: 0n,
			mentionable: false,
			managed: false,
		});
		expect(state.roles("1").map((r) => r.name)).toEqual([
			"@everyone",
			"Mods",
		]);
		expect(state.channel("20")).toEqual({
			id: "20",
			guildId: "1",
			type: 0,
			name: "general",
			topic: "hi",
			parentId: undefined,
			categoryId: undefined,
		});
		expect(state.channel("21")?.topic).toBeUndefined();
		expect(state.channel("22")?.categoryId).toBe("23");
		expect(state.channel("30")).toMatchObject({
			name: "thread",
			parentId: "20",
			categoryId: undefined,
		});
	});

	it("follows updates and deletions", () => {
		const { state, emit } = setup();
		emit("GUILD_UPDATE", {
			id: "1",
			name: "Renamed",
			owner_id: "2",
			roles: [role("1", "@everyone", 0), role("10", "Staff", 1)],
		});
		expect(state.guildName("1")).toBe("Renamed");
		expect(state.role("1", "10")?.name).toBe("Staff");
		emit("GUILD_ROLE_UPDATE", {
			guild_id: "1",
			role: role("10", "Helpers", 2),
		});
		expect(state.role("1", "10")).toMatchObject({
			name: "Helpers",
			position: 2,
		});
		emit("CHANNEL_UPDATE", {
			id: "20",
			guild_id: "1",
			type: 0,
			name: "chat",
			topic: null,
		});
		expect(state.channel("20")).toMatchObject({
			name: "chat",
			topic: undefined,
		});
		emit("CHANNEL_DELETE", { id: "20", guild_id: "1", type: 0 });
		expect(state.channel("20")).toBeUndefined();
		emit("GUILD_DELETE", { id: "1" });
		expect(state.guildName("1")).toBeUndefined();
		expect(state.roles("1")).toEqual([]);
	});

	it("lists a guild's channels and gives a channel's overwrites", () => {
		const { state, emit } = setup();
		expect(state.guildChannels("1").map((c) => c.name)).toEqual([
			"general",
			"voice",
			"in-category",
			"CATEGORY",
			"thread",
		]);
		expect(state.guildChannels("9")).toEqual([]);
		const overwrites = [
			{ id: "1", type: 0, allow: "0", deny: "1024" },
			{ id: "2", type: 1, allow: "1024", deny: "0" },
		];
		emit("CHANNEL_CREATE", {
			id: "24",
			guild_id: "1",
			type: 4,
			name: "TICKETS",
			permission_overwrites: overwrites,
		});
		expect(state.overwrites("24")).toEqual([
			{ id: "1", type: 0, allow: 0n, deny: 1024n },
			{ id: "2", type: 1, allow: 1024n, deny: 0n },
		]);
		expect(state.guildChannels("1").map((c) => c.id)).toContain("24");
		expect(state.overwrites("20")).toEqual([]);
		expect(state.overwrites("30")).toBeUndefined(); // a thread
		expect(state.overwrites("99")).toBeUndefined();
		emit("CHANNEL_DELETE", { id: "24", guild_id: "1", type: 4 });
		expect(state.guildChannels("1").map((c) => c.id)).not.toContain("24");
	});
});

describe("GuildState emojis and shards", () => {
	it("keeps the guild's custom emojis and follows their updates", () => {
		const { state, emit } = setup();
		expect(state.hasEmoji("1", "40")).toBe(false);
		emit("GUILD_EMOJIS_UPDATE", {
			guild_id: "1",
			emojis: [
				{ id: "40", name: "pog" },
				{ id: "41", name: "wave", animated: true },
			],
		});
		expect(state.hasEmoji("1", "40")).toBe(true);
		expect(state.emojis("1")).toEqual([
			{ id: "40", name: "pog", animated: false },
			{ id: "41", name: "wave", animated: true },
		]);
		expect(state.emoji("1", "41")).toEqual({
			id: "41",
			name: "wave",
			animated: true,
		});
		expect(state.emoji("2", "41")).toBe(undefined);
		expect(state.hasEmoji("2", "40")).toBe(false);
		emit("GUILD_EMOJIS_UPDATE", { guild_id: "1", emojis: [] });
		expect(state.hasEmoji("1", "40")).toBe(false);
		expect(state.shardOf("1")).toBe(0);
		expect(state.shardOf("2")).toBe(undefined);
	});
});

describe("GuildState permissions", () => {
	it("a channel of another guild gives a member no permissions there", () => {
		const { core, emit } = fakeCore();
		const state = withLiteralIds(new GuildState(core));
		emit("READY", {
			user: { id: "100" },
			application: { id: "100" },
			guilds: [],
		});
		const guild = (id: string, channel: string, everyone: bigint) => ({
			id,
			name: "G" + id,
			owner_id: "9",
			roles: [
				{ ...role(id, "@everyone", 0), permissions: String(everyone) },
			],
			members: [{ user: { id: "100" }, roles: [] }],
			channels: [{ id: channel, type: 0, name: "general" }],
		});
		const MANAGE = 1n << 13n; // Manage Messages
		emit("GUILD_CREATE", guild("1", "21", 0n));
		// in guild 2 everyone has Manage Messages
		emit("GUILD_CREATE", guild("2", "22", MANAGE));
		expect(state.permissionsFor("2", "22", "5", [])).toBe(MANAGE);
		// a member of guild 1 (roles from guild 1) asking about guild 2's channel: none
		expect(state.permissionsFor("1", "22", "5", [])).toBe(0n);
		// the guild's owner too: owners own their guild only
		expect(state.permissionsFor("1", "22", "9", [])).toBe(0n);
		expect(state.permissionsFor("1", "unknown", "5", [])).toBeUndefined();
	});
});

describe("GuildState joins and removals", () => {
	function withEvents() {
		const { core, emit } = fakeCore();
		const state = withLiteralIds(new GuildState(core));
		const events: string[] = [];
		state.listen({
			joined: (id) => events.push("joined " + id),
			left: (id) => events.push("left " + id),
		});
		const ready = (ids: string[]) =>
			emit("READY", {
				user: { id: "100" },
				application: { id: "100" },
				guilds: ids.map((id) => ({ id, unavailable: true })),
			});
		const create = (id: string) =>
			emit("GUILD_CREATE", {
				id,
				name: "G" + id,
				owner_id: "2",
				roles: [role(id, "@everyone", 0)],
			});
		return { state, emit, events, ready, create };
	}

	it("a GUILD_DELETE is a removal, an unavailable one isn't; a later GUILD_CREATE is a join", () => {
		const { state, emit, events, ready, create } = withEvents();
		ready(["1", "2"]);
		create("1");
		create("2");
		create("3");
		emit("GUILD_DELETE", { id: "1", unavailable: true });
		emit("GUILD_DELETE", { id: "2" });
		expect(events).toEqual(["joined 3", "left 2"]);
		expect(state.has("1")).toBe(true);
		expect(state.has("2")).toBe(false);
	});

	it("a guild missing from a fresh READY is a removal; an unavailable one in READY isn't", () => {
		const { state, emit, events, ready, create } = withEvents();
		ready(["1", "2", "3"]);
		create("1");
		create("2");
		create("3");
		emit("GUILD_DELETE", { id: "3", unavailable: true });
		// a new session (re-identify): guild 2 removed the bot meanwhile; guild 3 is still
		// unavailable, and listed
		ready(["1", "3"]);
		expect(events).toEqual(["left 2"]);
		expect(state.has("2")).toBe(false);
		expect(state.has("3")).toBe(true);
		// the GUILD_CREATEs after it aren't joins
		create("1");
		create("3");
		expect(events).toEqual(["left 2"]);
	});

	it("a fresh READY on one shard leaves the other shard's guilds alone", () => {
		const { core, emit } = fakeCore();
		const state = withLiteralIds(new GuildState(core));
		const left: string[] = [];
		state.listen({ joined: () => {}, left: (id) => left.push(id) });
		const ready = (shard: number, ids: string[]) =>
			emit(
				"READY",
				{
					user: { id: "100" },
					application: { id: "100" },
					guilds: ids.map((id) => ({ id, unavailable: true })),
				},
				shard,
			);
		ready(0, ["1"]);
		ready(1, ["2"]);
		ready(0, []);
		expect(left).toEqual(["1"]);
		expect(state.shardOf("2")).toBe(1);
	});
});

describe("GuildState permissions", () => {
	const VIEW = 1n << 10n;
	const SEND = 1n << 11n;
	function permissionsGuild() {
		const { core, emit } = fakeCore();
		const state = withLiteralIds(new GuildState(core));
		emit("READY", {
			user: { id: "100" },
			application: { id: "100" },
			guilds: [],
		});
		emit("GUILD_CREATE", {
			id: "1",
			name: "Guild",
			owner_id: "2",
			roles: [
				{ ...role("1", "@everyone", 0), permissions: String(VIEW) },
				role("10", "Mods", 1),
			],
			members: [{ user: { id: "100" }, roles: ["10"] }],
			channels: [
				{
					id: "20",
					type: 0,
					name: "general",
					permission_overwrites: [
						// @everyone can't see it, Mods can and may send, member 5 can't send
						{ id: "1", type: 0, allow: "0", deny: String(VIEW) },
						{
							id: "10",
							type: 0,
							allow: String(VIEW | SEND),
							deny: "0",
						},
						{ id: "5", type: 1, allow: "0", deny: String(SEND) },
					],
				},
			],
			threads: [{ id: "30", type: 11, name: "thread", parent_id: "20" }],
		});
		return state;
	}

	it("applies @everyone, role and member overwrites in Discord's order", () => {
		const state = permissionsGuild();
		expect(state.permissionsFor("1", "20", "4", [])).toBe(0n);
		expect(state.permissionsFor("1", "20", "4", ["10"])).toBe(VIEW | SEND);
		expect(state.permissionsFor("1", "20", "5", ["10"])).toBe(VIEW);
		// a thread has its parent's
		expect(state.permissionsFor("1", "30", "5", ["10"])).toBe(VIEW);
		// the bot (role 10)
		expect(state.botPermissionsFor("20")).toBe(VIEW | SEND);
	});

	it("gives the owner everything, and a channel of another guild nothing", () => {
		const state = permissionsGuild();
		// every permission, Administrator (1 << 3) included, whatever the overwrites
		const ADMINISTRATOR = 1n << 3n;
		const owner = state.permissionsFor("1", "20", "2", [])!;
		expect(owner & (VIEW | SEND | ADMINISTRATOR)).toBe(
			VIEW | SEND | ADMINISTRATOR,
		);
		expect(state.permissionsFor("9", "20", "4", ["10"])).toBe(0n);
		expect(state.permissionsFor("1", "99", "4", [])).toBeUndefined();
	});
});

describe("GuildState botOutranks", () => {
	function rankedGuild(owner = "2") {
		const { core, emit } = fakeCore();
		const state = withLiteralIds(new GuildState(core));
		emit("READY", {
			user: { id: "100" },
			application: { id: "100" },
			guilds: [],
		});
		emit("GUILD_CREATE", {
			id: "1",
			name: "Guild",
			owner_id: owner,
			roles: [
				role("1", "@everyone", 0),
				role("10", "Bot", 2),
				role("9", "Older at 2", 2),
				role("12", "Newer at 2", 2),
				role("13", "Below", 1),
				role("14", "Above", 3),
			],
			members: [{ user: { id: "100" }, roles: ["10"] }],
		});
		return state;
	}

	it("compares the highest roles, ties going to the lower id", () => {
		const state = rankedGuild();
		expect(state.botOutranks("1", "5", [])).toBe(true);
		expect(state.botOutranks("1", "5", ["13"])).toBe(true);
		expect(state.botOutranks("1", "5", ["13", "14"])).toBe(false);
		// at the bot's position (2), the older role (lower id) is higher
		expect(state.botOutranks("1", "5", ["12"])).toBe(true);
		expect(state.botOutranks("1", "5", ["9"])).toBe(false);
		expect(state.botOutranks("1", "5", ["10"])).toBe(false);
		// unknown roles don't count
		expect(state.botOutranks("1", "5", ["99"])).toBe(true);
	});

	it("never outranks the owner or itself, and is unknown for an unknown guild", () => {
		const state = rankedGuild();
		expect(state.botOutranks("1", "2", [])).toBe(false);
		expect(state.botOutranks("1", "100", [])).toBe(false);
		expect(state.botOutranks("9", "5", [])).toBeUndefined();
		// a bot that owns the server outranks everyone else
		expect(rankedGuild("100").botOutranks("1", "5", ["14"])).toBe(true);
	});
});
