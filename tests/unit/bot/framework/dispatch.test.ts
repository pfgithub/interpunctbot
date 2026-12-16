// src/bot/framework/{text,events}.ts: reading prefixes, matching text commands, feature
// event hooks and transient collectors.

import { asGuildId } from "../../helpers/ids";
import type * as d from "discord-api-types/v10";
import { describe, expect, it, vi } from "vitest";
import {
	Collectors,
	MAX_COLLECTOR_MS,
	runMemberAddHooks,
	runBackgroundMessageHooks,
	runMemberRemoveHooks,
	runMessageHooks,
	runReactionHooks,
	type ReactionCtx,
} from "../../../../src/bot/framework/events";
import { branded } from "../../../../src/bot/framework/payloads";
import type { GuildId } from "../../../../src/lib/snowflake";
import type { BackgroundCtx } from "../../../../src/bot/framework/timers";
import type { Feature } from "../../../../src/bot/framework/feature";
import { testCtx } from "../../helpers/test-ctx";
import {
	parsePrefix,
	TextRegistry,
	type TextEntry,
} from "../../../../src/bot/framework/text";

const BOT = "100";

describe("parsePrefix", () => {
	const guild = (content: string, guildPrefix = "ip!") =>
		parsePrefix(content, { botUserId: BOT, guildPrefix });
	const dm = (content: string) =>
		parsePrefix(content, { botUserId: BOT, guildPrefix: undefined });

	it("reads the guild's prefix, the mention and nothing else in guilds", () => {
		expect(guild("ip!test x")).toEqual({
			commandText: "test x",
			kind: "prefix_default",
		});
		expect(guild("IP!  test ")).toEqual({
			commandText: "test",
			kind: "prefix_default",
		});
		expect(guild("$test", "$")).toEqual({
			commandText: "test",
			kind: "prefix_custom",
		});
		expect(guild("ip!test", "$")).toBeUndefined();
		expect(guild(`<@${BOT}> test`)).toEqual({
			commandText: "test",
			kind: "mention",
		});
		expect(guild(`<@!${BOT}>test`)).toEqual({
			commandText: "test",
			kind: "mention",
		});
		expect(guild("hello")).toBeUndefined();
		expect(guild("ip!")).toEqual({
			commandText: "",
			kind: "prefix_default",
		});
	});

	it("a prefix whose letters change length in lower case: the command after it", () => {
		// "İ" lower-cases to "i" and a combining dot (two code units)
		expect(guild("İ!test", "i\u0307!")?.commandText).toBe("test");
		expect(guild("i\u0307!test", "İ!")?.commandText).toBe("test");
	});

	it("matches a prefix with capitals in any case", () => {
		for (const text of ["Q!test", "q!test"])
			expect(guild(text, "Q!")).toEqual({
				commandText: "test",
				kind: "prefix_custom",
			});
	});

	it("needs no prefix in DMs", () => {
		for (const text of ["test", "ip!test", `<@${BOT}> test`])
			expect(dm(text)).toEqual({ commandText: "test", kind: "dm" });
	});
});

describe("TextRegistry", () => {
	const entry = (name: string): TextEntry<void> => ({
		name,
		run: () => Promise.resolve("ok"),
	});
	const registry = new TextRegistry<void>([
		["warn", entry("warn")],
		["warn eventually", entry("warn eventually")],
		["rw", entry("randomword")],
		["test", entry("test")],
	]);
	const match = (text: string) => {
		const m = registry.match(text);
		return m && { name: m.name, entry: m.entry.name, args: m.args };
	};

	it("takes the longest name that ends at a space or the end", () => {
		expect(match("warn")).toEqual({
			name: "warn",
			entry: "warn",
			args: "",
		});
		expect(match("WARN Eventually  now ")).toEqual({
			name: "warn eventually",
			entry: "warn eventually",
			args: "now",
		});
		expect(match("warn  x")).toEqual({
			name: "warn",
			entry: "warn",
			args: "x",
		});
		expect(match("rw")?.entry).toBe("randomword");
		expect(match("testing")).toBeUndefined();
		expect(match("nothing")).toBeUndefined();
	});

	it("falls back to a shorter name when a longer one doesn't end at a space", () => {
		expect(match("warn eventuallyx")).toEqual({
			name: "warn",
			entry: "warn",
			args: "eventuallyx",
		});
	});

	it("refuses a name twice", () => {
		expect(
			() =>
				new TextRegistry<void>([
					["a", entry("a")],
					["a", entry("b")],
				]),
		).toThrow('two text commands named "a"');
	});
});

const message = branded.message({
	id: "1",
	channel_id: "c",
} as d.GatewayMessageCreateDispatchData);
const reaction = branded.reaction({
	message_id: "m",
	channel_id: "c",
	user_id: "u",
} as d.GatewayMessageReactionAddDispatchData);

describe("feature event hooks", () => {
	it("runs every message hook in order; ignored messages only reach the hooks that ask", async () => {
		const ran: string[] = [];
		const hook = (name: string, ignored?: boolean): Feature => ({
			name,
			events: {
				message: {
					ignored,
					run: () => {
						ran.push(name);
						return Promise.resolve();
					},
				},
			},
		});
		const features = [hook("a", true), { name: "none" }, hook("b")];
		await runMessageHooks(features, message, false);
		expect(ran).toEqual(["a", "b"]);
		ran.length = 0;
		await runMessageHooks(features, message, true);
		expect(ran).toEqual(["a"]);
	});

	it("background message hooks run beside the others, all at once; one's error is reported and the rest go on", async () => {
		const ran: string[] = [];
		const reported: unknown[] = [];
		let release!: () => void;
		const held = new Promise<void>((r) => (release = r));
		const features: Feature[] = [
			{
				name: "slow",
				events: {
					message: {
						background: true,
						run: async () => {
							await held;
							ran.push("slow");
						},
					},
				},
			},
			{
				name: "failing",
				events: {
					message: {
						background: true,
						run: () => Promise.reject(new Error("no")),
					},
				},
			},
			{
				name: "inline",
				events: {
					message: {
						run: () => {
							ran.push("inline");
							return Promise.resolve();
						},
					},
				},
			},
		];
		// the inline hooks don't run the background ones
		await runMessageHooks(features, message, false);
		expect(ran).toEqual(["inline"]);
		const done = runBackgroundMessageHooks(
			features,
			message,
			false,
			() => ({}) as BackgroundCtx,
			(e) => reported.push(e),
		);
		await Promise.resolve();
		expect(ran).toEqual(["inline"]);
		release();
		await done;
		expect(ran).toEqual(["inline", "slow"]);
		expect(reported).toEqual([new Error("no")]);
	});

	it("message hooks get a ctx for the message's guild, none in DMs", async () => {
		const seen: (string | undefined)[] = [];
		const features: Feature[] = [
			{
				name: "a",
				events: {
					message: {
						run: (_msg, ctx) => {
							seen.push(ctx?.guild.id);
							return Promise.resolve();
						},
					},
				},
			},
		];
		const ctxFor = (guildId: string) =>
			({ guild: { id: guildId } }) as BackgroundCtx;
		await runMessageHooks(
			features,
			{ ...message, guild_id: "g" as GuildId },
			false,
			ctxFor,
		);
		await runMessageHooks(features, message, false, ctxFor);
		expect(seen).toEqual(["g", undefined]);
	});

	it("runs every member hook in order, with the guild's ctx", async () => {
		const ran: string[] = [];
		const hooks = (name: string): Feature => ({
			name,
			events: {
				memberAdd: (m, ctx) => {
					ran.push(`${name} joined ${m.user.id} in ${ctx.guild.id}`);
					return Promise.resolve();
				},
				memberRemove: (m, ctx) => {
					ran.push(`${name} left ${m.user.id} in ${ctx.guild.id}`);
					return Promise.resolve();
				},
			},
		});
		const features = [hooks("a"), { name: "none" }, hooks("b")];
		const ctx = { guild: { id: "g" } } as BackgroundCtx;
		await runMemberAddHooks(
			features,
			branded.memberAdd({
				guild_id: "g",
				user: { id: "u" },
			} as d.GatewayGuildMemberAddDispatchData),
			ctx,
		);
		await runMemberRemoveHooks(
			features,
			branded.memberRemove({
				guild_id: "g",
				user: { id: "u" },
			} as d.GatewayGuildMemberRemoveDispatchData),
			ctx,
		);
		expect(ran).toEqual([
			"a joined u in g",
			"b joined u in g",
			"a left u in g",
			"b left u in g",
		]);
	});

	it("runs reaction hooks in order until one handles the reaction", async () => {
		const ran: string[] = [];
		const ctx = testCtx() as ReactionCtx;
		const hook = (name: string, handled: boolean): Feature => ({
			name,
			events: {
				reactionAdd: (_r, got) => {
					ran.push(name + (got === ctx ? "" : "?"));
					return Promise.resolve(handled);
				},
			},
		});
		expect(
			await runReactionHooks(
				[hook("a", false), hook("b", true), hook("c", true)],
				reaction,
				ctx,
			),
		).toBe(true);
		expect(ran).toEqual(["a", "b"]);
		expect(await runReactionHooks([hook("d", false)], reaction, ctx)).toBe(
			false,
		);
	});
});

describe("Collectors", () => {
	it("delivers a message's reactions and a channel's messages until ended", async () => {
		const collectors = new Collectors();
		const got: string[] = [];
		const r = collectors.collect({
			guildId: asGuildId("g"),
			channelId: "c",
			messageId: "m",
			onReaction: (x) => got.push("reaction " + x.user_id),
		});
		const m = collectors.collect({
			guildId: asGuildId("g"),
			channelId: "c",
			onMessage: (x) => got.push("message " + x.id),
		});
		collectors.reactionAdded(reaction);
		collectors.reactionAdded({ ...reaction, message_id: "other" });
		collectors.messageCreated(message);
		collectors.messageCreated({ ...message, channel_id: "other" });
		expect(got).toEqual(["reaction u", "message 1"]);
		expect(collectors.size).toBe(2);

		r.end();
		m.end();
		await r.done;
		await m.done;
		collectors.reactionAdded(reaction);
		collectors.messageCreated(message);
		expect(got).toHaveLength(2);
		expect(collectors.size).toBe(0);
	});

	it("ends after its time, and after 15 minutes at most", () => {
		vi.useFakeTimers();
		try {
			const collectors = new Collectors();
			const ended: string[] = [];
			const watch = (name: string, afterMs?: number) =>
				void collectors
					.collect({
						guildId: undefined,
						channelId: name,
						onMessage: () => {},
						...(afterMs === undefined ? {} : { ends: { afterMs } }),
					})
					.done.then(() => ended.push(name));
			watch("ten seconds", 10_000);
			watch("default");
			watch("an hour", 60 * 60 * 1000);
			vi.advanceTimersByTime(10_000);
			expect(collectors.size).toBe(2);
			vi.advanceTimersByTime(MAX_COLLECTOR_MS);
			expect(collectors.size).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("with idleMs, ends once nothing has arrived for that long, however long it runs", () => {
		vi.useFakeTimers();
		try {
			const collectors = new Collectors();
			collectors.collect({
				guildId: asGuildId("g"),
				channelId: "c",
				messageId: "m",
				onReaction: () => {},
				ends: { idleMs: 60_000 },
			});
			for (let i = 0; i < 20; i++) {
				vi.advanceTimersByTime(59_000);
				collectors.reactionAdded(reaction);
			}
			expect(collectors.size).toBe(1); // past MAX_COLLECTOR_MS
			vi.advanceTimersByTime(60_000);
			expect(collectors.size).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("refuses a guild's collector in a process that doesn't get the guild's events", () => {
		const collectors = new Collectors({ ownsGuild: (id) => id === "mine" });
		const watch = (guildId: string | undefined) =>
			collectors
				.collect({
					guildId:
						guildId === undefined ? undefined : asGuildId(guildId),
					channelId: "c",
					onMessage: () => {},
				})
				.end();
		expect(() => watch("mine")).not.toThrow();
		expect(() => watch(undefined)).not.toThrow(); // DMs
		expect(() => watch("theirs")).toThrow(
			"assertion failed: a collector for guild theirs in a process that doesn't get its events",
		);
	});
});
