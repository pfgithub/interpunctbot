// Boots the real bot (built/src/bot/main.js) as a child process against a FakeDiscord.
//
// Each test file gets its own fake Discord, temp config dir and fresh migrated
// database (test-db.ts: SQLite, or Postgres with TEST_PG_URL). Tests inside a file share one bot process, so give each test
// its own guild (discord.createGuild) instead of resetting state.

import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest";
import { FakeDiscord } from "../../sim/fake-discord";
import {
	startBot,
	type BotOptions,
	type BotProcess,
} from "../../sim/start-bot";

export {
	startBot,
	type BotOptions,
	type BotProcess,
} from "../../sim/start-bot";
export { dbJson, openDb } from "../../sim/test-db";
export { freePort } from "./ports";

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
	/** what of the bot's output and events earlier tests have checked */
	const marks = { output: 0, event: 0 };

	// A bot that can't start (a failing beforeStart, a crash at startup) fails every test of
	// the file with that error: vitest would report a failing beforeAll's tests as skipped.
	let startError: unknown;
	beforeAll(async () => {
		try {
			ctx.discord = await FakeDiscord.start();
			if (opts.shards) ctx.discord.recommendedShards = opts.shards;
			ctx.bot = await startBot(ctx.discord, opts);
			marks.output = ctx.bot.output().length;
			marks.event = ctx.bot.events().length;
		} catch (e) {
			startError = e;
		}
	}, 60_000);
	beforeEach(() => {
		if (startError !== undefined)
			throw new Error("the bot didn't start", { cause: startError });
		// what the string review shows a recorded message came from
		const state = expect.getState();
		ctx.discord.recordLabel = `${path.basename(state.testPath ?? "")} > ${state.currentTestName ?? ""}`;
	});

	afterEach((test) => {
		if (test.task.result?.state === "fail" && ctx.bot)
			printOutput(ctx.bot, marks, test.task.name);
		if (ctx.bot) checkBot(ctx.bot, marks);
		if (ctx.discord) checkDiscord(ctx.discord);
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

/** A failed test's bot output, and the edge's. */
function printOutput(
	bot: BotProcess,
	marks: { output: number },
	testName: string,
): void {
	console.log(
		`--- bot output during "${testName}" ---\n` +
			bot.output().slice(marks.output).slice(-6000),
	);
	if (bot.edge)
		console.log(
			"--- edge output (tail) ---\n" +
				bot.edgeOutput().slice(process.env.TEST_EDGE_FULL ? 0 : -3000),
		);
}

/** The test fails if the bot logged an error or the edge refused a request, unless allowed. */
function checkBot(
	bot: BotProcess,
	marks: { output: number; event: number },
): void {
	const output = bot.output();
	// error-level lines (journald priority 0-3): unhandled rejections, failed
	// handlers, the bot's own test-only assertions
	const errors = output
		.slice(marks.output)
		.split("\n")
		.filter((l) => /^<[0-3]>/.test(l));
	marks.output = output.length;
	const errorsAllowed = bot.errorLogsAllowed;
	bot.errorLogsAllowed = false;
	if (!errorsAllowed)
		expect(
			errors,
			"the bot logged errors; call t.bot.allowErrorLogs() if intended",
		).toEqual([]);
	const events = bot.events();
	const refused = events
		.slice(marks.event)
		.filter((e) => e.event === "edgeRefused");
	marks.event = events.length;
	const refusalsAllowed = bot.edgeRefusalsAllowed;
	bot.edgeRefusalsAllowed = false;
	if (!refusalsAllowed)
		expect(
			refused,
			"the edge refused requests; call t.bot.allowEdgeRefusals() if intended",
		).toEqual([]);
}

/**
 * The test fails if the bot called a route the fake doesn't have, answered an interaction
 * as Discord wouldn't let it, or pinged unless allowed; the fake is reset for the next.
 */
function checkDiscord(discord: FakeDiscord): void {
	const unhandled = discord.unhandled.splice(0);
	const pings = discord.pings.splice(0);
	const pingsAllowed = discord.pingsAllowed;
	const interactionErrors = discord.interactionErrors.splice(0);
	discord.resetBetweenTests();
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
			discord.redact(pings),
			"bot sent messages that would ping @everyone/@here or a role; call t.discord.allowPings() if intended",
		).toEqual([]);
	}
}
