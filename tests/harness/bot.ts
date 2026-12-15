// Boots the real bot (built/src/bot/main.js) as a child process against a FakeDiscord.
//
// Each test file gets its own fake Discord, temp config dir and fresh migrated
// SQLite database. Tests inside a file share one bot process, so give each test
// its own guild (discord.createGuild) instead of resetting state.

import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest";
import { FakeDiscord } from "./fake-discord";
import { startBot, type BotOptions, type BotProcess } from "./start-bot";

export {
	dbJson,
	freePort,
	openDb,
	startBot,
	type BotOptions,
	type BotProcess,
} from "./start-bot";

/**
 * Standard setup for a scenario file: one fake Discord + one bot for the file.
 * Fails any test that made the bot call a REST route the fake doesn't implement,
 * and prints the bot's output when a test fails.
 */
export function useBot(opts: BotOptions = {}): {
	discord: FakeDiscord;
	bot: BotProcess;
} {
	const ctx = {} as { discord: FakeDiscord; bot: BotProcess };
	let outputMark = 0;
	let edgeMark = 0;

	// A bot that can't start (a failing beforeStart, a crash at startup) fails every test of
	// the file with that error: vitest would report a failing beforeAll's tests as skipped.
	let startError: unknown;
	beforeAll(async () => {
		try {
			ctx.discord = await FakeDiscord.start();
			if (opts.shards) ctx.discord.recommendedShards = opts.shards;
			ctx.bot = await startBot(ctx.discord, opts);
			outputMark = ctx.bot.output().length;
		} catch (e) {
			startError = e;
		}
	}, 60_000);
	beforeEach(() => {
		if (startError !== undefined)
			throw new Error("the bot didn't start", { cause: startError });
	});

	afterEach((ctx_) => {
		const failed = ctx_.task.result?.state === "fail";
		if (failed && ctx.bot) {
			console.log(
				`--- bot output during "${ctx_.task.name}" ---\n` +
					ctx.bot.output().slice(outputMark).slice(-6000),
			);
			if (ctx.bot.edge)
				console.log(
					"--- edge output (tail) ---\n" +
						ctx.bot
							.edgeOutput()
							.slice(process.env.TEST_EDGE_FULL ? 0 : -3000),
				);
		}
		if (ctx.bot) {
			const output = ctx.bot.output();
			const assertions = output
				.slice(outputMark)
				.split("\n")
				.filter((l) => l.includes("assertion failed"));
			outputMark = output.length;
			// test-only checks in the bot (e.g. src/bot/framework/collectors.ts)
			expect(assertions, "the bot failed an assertion").toEqual([]);
		}
		if (ctx.bot?.edge) {
			const refused = ctx.bot
				.edgeOutput()
				.slice(edgeMark)
				.split("\n")
				.filter((l) => l.startsWith("edge: refused"));
			edgeMark = ctx.bot.edgeOutput().length;
			const allowed = ctx.bot.edgeRefusalsAllowed;
			ctx.bot.edgeRefusalsAllowed = false;
			if (!allowed)
				expect(
					refused,
					"the edge refused requests; call t.bot.allowEdgeRefusals() if intended",
				).toEqual([]);
		}
		if (ctx.discord) {
			const unhandled = ctx.discord.unhandled.splice(0);
			const pings = ctx.discord.pings.splice(0);
			const pingsAllowed = ctx.discord.pingsAllowed;
			const interactionErrors = ctx.discord.interactionErrors.splice(0);
			ctx.discord.slowRoutes.clear();
			ctx.discord.refuseRoutes.clear();
			ctx.discord.slowResponses.clear();
			ctx.discord.heldResponses.clear();
			ctx.discord.pingsAllowed = false;
			expect(
				unhandled.map((c) => `${c.method} ${c.path}`),
				"bot called REST routes the fake Discord doesn't implement",
			).toEqual([]);
			expect(
				interactionErrors,
				"bot sent interaction responses Discord would reject (double ack, too late, or followup before the response)",
			).toEqual([]);
			if (!pingsAllowed) {
				expect(
					ctx.discord.redact(pings),
					"bot sent messages that would ping @everyone/@here or a role; call t.discord.allowPings() if intended",
				).toEqual([]);
			}
		}
	});

	afterAll(async () => {
		await ctx.bot?.stop();
		await ctx.discord?.stop();
	});

	return new Proxy(ctx, {
		get(target, key: keyof typeof ctx) {
			if (!target[key])
				throw new Error(
					`useBot(): ${String(key)} is only available inside tests/hooks`,
				);
			return target[key];
		},
	});
}
