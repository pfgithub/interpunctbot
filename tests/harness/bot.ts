// Boots the real bot (built/src/bot/main.js) as a child process against a FakeDiscord.
//
// Each test file gets its own fake Discord, temp config dir and fresh migrated
// database (test-db.ts: SQLite, or Postgres with TEST_PG_URL). Tests inside a file share one bot process, so give each test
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
	let eventMark = 0;

	// A bot that can't start (a failing beforeStart, a crash at startup) fails every test of
	// the file with that error: vitest would report a failing beforeAll's tests as skipped.
	let startError: unknown;
	beforeAll(async () => {
		try {
			ctx.discord = await FakeDiscord.start();
			if (opts.shards) ctx.discord.recommendedShards = opts.shards;
			ctx.bot = await startBot(ctx.discord, opts);
			outputMark = ctx.bot.output().length;
			eventMark = ctx.bot.events().length;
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
			// error-level lines (journald priority 0-3): unhandled rejections, failed
			// handlers, the bot's own test-only assertions
			const errors = output
				.slice(outputMark)
				.split("\n")
				.filter((l) => /^<[0-3]>/.test(l));
			outputMark = output.length;
			const errorsAllowed = ctx.bot.errorLogsAllowed;
			ctx.bot.errorLogsAllowed = false;
			if (!errorsAllowed)
				expect(
					errors,
					"the bot logged errors; call t.bot.allowErrorLogs() if intended",
				).toEqual([]);
			const events = ctx.bot.events();
			const refused = events
				.slice(eventMark)
				.filter((e) => e.event === "edgeRefused");
			eventMark = events.length;
			const refusalsAllowed = ctx.bot.edgeRefusalsAllowed;
			ctx.bot.edgeRefusalsAllowed = false;
			if (!refusalsAllowed)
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
			ctx.discord.resetBetweenTests();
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
