// src/bot/framework/timers.ts: timed event kinds, ctx.schedule and running a stored event.

import { describe, expect, it } from "vitest";
import { createCtx, type Runtime } from "../../../../src/bot/framework/context";
import { FeatureRegistry } from "../../../../src/bot/framework/feature";
import { Framework } from "../../../../src/bot/framework/framework";
import { fakeGuildState, testCtx } from "../../helpers/test-ctx";
import { catalogFor } from "../../../../src/bot/catalogs";
import {
	timedEvent,
	type BackgroundCtx,
} from "../../../../src/bot/framework/timers";

const ran: { guildId: string; payload: { n: number }; due: number }[] = [];
const ping = timedEvent<{ n: number }>({
	kind: "test_ping",
	parse: (data) => {
		const n = (data as { n?: unknown } | null)?.n;
		return typeof n === "number" ? { n } : undefined;
	},
	async run(ctx: BackgroundCtx, payload, { due }) {
		ran.push({ guildId: ctx.guild.id, payload, due });
	},
});

function setup() {
	const queued: unknown[][] = [];
	const canceled: string[] = [];
	const settings = testCtx().guild!.settings;
	const runtime = {
		catalog: catalogFor,
		guilds: fakeGuildState("100", []),
		settings: () => settings,
		discord: testCtx().discord,
		schedule: async (...args: unknown[]) => {
			queued.push(args);
		},
		isScheduled: async (key: string) => key === "PING:1",
		cancelScheduled: async (key: string) => {
			canceled.push(key);
		},
		now: () => 7,
	} as unknown as Runtime;
	const fw = new Framework([{ name: "t", timedEvents: [ping] }], runtime);
	return { runtime, fw, queued, canceled };
}

const at = (guildId: string | undefined) => ({
	surface: "component" as const,
	guildId,
	channelId: "2",
	userId: "3",
	roles: [],
});

describe("timed events", () => {
	it("ctx.schedule queues the kind, the payload and the options in the ctx's guild", async () => {
		const { runtime, queued } = setup();
		await createCtx(runtime, at("1")).schedule(
			ping,
			{ n: 5 },
			{ in: 60_000, key: "PING:1" },
		);
		expect(queued).toEqual([
			["1", "test_ping", { n: 5 }, { in: 60_000, key: "PING:1" }],
		]);
	});

	it("refuses to schedule outside a guild, or with a key over 100 characters", async () => {
		const { runtime, queued } = setup();
		await expect(
			createCtx(runtime, at(undefined)).schedule(
				ping,
				{ n: 1 },
				{ in: 1, key: "x" },
			),
		).rejects.toThrow("not in a guild");
		await expect(
			createCtx(runtime, at("1")).schedule(
				ping,
				{ n: 1 },
				{ in: 1, key: "x".repeat(101) },
			),
		).rejects.toThrow("key too long");
		expect(queued).toEqual([]);
	});

	it("runs a stored event with a ctx for its guild", async () => {
		const { fw } = setup();
		ran.length = 0;
		await fw.runTimedEvent("9", "test_ping", { n: 3 }, 5);
		expect(ran).toEqual([{ guildId: "9", payload: { n: 3 }, due: 5 }]);
		const ctx = fw.backgroundCtx("9");
		expect(ctx.guild.id).toBe("9");
		expect(ctx.now()).toBe(7);
	});

	it("ctx.isScheduled asks the scheduler by key, from a handler and in the background", async () => {
		const { runtime, fw } = setup();
		const ctx = createCtx(runtime, at("1"));
		expect(await ctx.isScheduled("PING:1")).toBe(true);
		expect(await ctx.isScheduled("PING:2")).toBe(false);
		expect(await fw.backgroundCtx("9").isScheduled("PING:1")).toBe(true);
	});

	it("ctx.cancelScheduled cancels by key, from a handler and in the background", async () => {
		const { runtime, fw, canceled } = setup();
		await createCtx(runtime, at("1")).cancelScheduled("PING:1");
		await fw.backgroundCtx("9").cancelScheduled("PING:2");
		expect(canceled).toEqual(["PING:1", "PING:2"]);
	});

	it("refuses unknown kinds and data that doesn't parse", async () => {
		const { fw } = setup();
		await expect(fw.runTimedEvent("1", "gone", {}, 0)).rejects.toThrow(
			"unknown timed event kind: gone",
		);
		await expect(
			fw.runTimedEvent("1", "test_ping", { n: "x" }, 0),
		).rejects.toThrow("data doesn't parse");
	});

	it("kinds are words, and two features can't declare the same one", () => {
		expect(() =>
			timedEvent({ kind: "a b", parse: () => 1, run: async () => {} }),
		).toThrow("bad timed event kind");
		expect(
			() =>
				new FeatureRegistry([
					{ name: "a", timedEvents: [ping] },
					{ name: "b", timedEvents: [ping] },
				]),
		).toThrow('two timed events named "test_ping"');
	});
});
