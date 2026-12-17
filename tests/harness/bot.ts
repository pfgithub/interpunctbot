// Boots the real bot (built/src/bot/main.js) as a child process against a FakeDiscord.
//
// Each test file gets a fake Discord and a bot with a migrated database (test-db.ts: SQLite,
// or Postgres with TEST_PG_URL). Files of a worker that ask for the same options share them
// (shared-bots.ts), one file at a time, as servers share one bot in production; a file whose
// options need a bot of its own gets one. Tests inside a file share the file's bot, so give
// each test its own guild (discord.createGuild) instead of resetting state.

import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest";
import { FakeDiscord } from "../../sim/fake-discord";
import { waitForBot } from "../../sim/fake-discord/waiting";
import {
	startBot,
	type BotOptions,
	type BotProcess,
} from "../../sim/start-bot";
import { sharedBot, sharedKey } from "./shared-bots";

export { startBot, type BotProcess } from "../../sim/start-bot";
export { dbJson, openDb } from "../../sim/test-db";
export { freePort } from "./ports";

export type UseBotOptions = BotOptions & {
	/**
	 * A bot of the file's own, not shared with the worker's other files: for a file that
	 * checks what the bot does as it starts or stops, or what it holds for every server.
	 */
	ownBot?: boolean;
	/**
	 * Writes rows before the file's tests run, once its bot is up: for the file's own guilds,
	 * which the bot reads when they arrive (deliverGuild). Unlike beforeStart, the bot can be
	 * shared.
	 */
	seed?: (query: BotProcess["query"]) => Promise<void>;
};

/**
 * Whether files can share a bot with these options: not one that needs something before it
 * starts (rows, credentials, another build or cwd) or runs several processes or shards.
 */
function shareable(opts: UseBotOptions): boolean {
	return !(
		opts.ownBot ||
		opts.beforeStart ||
		opts.shards ||
		opts.botProcesses ||
		opts.credentials ||
		opts.cwd ||
		opts.root
	);
}

/**
 * Standard setup for a scenario file: a fake Discord and a bot, shared with the worker's
 * other files with the same options when they can be (UseBotOptions.ownBot).
 * Fails any test that made the bot call a REST route the fake doesn't implement,
 * and prints the bot's output when a test fails.
 */
export function useBot(opts: UseBotOptions = {}): {
	discord: FakeDiscord;
	bot: BotProcess;
} {
	const { ownBot: _, seed, ...botOpts } = opts;
	const share = shareable(opts);
	const ctx = {} as { discord: FakeDiscord; bot: BotProcess };
	/** the bot itself (ctx.bot is the file's view of it) */
	let bot: BotProcess | undefined;
	/** what of the bot's output and events earlier tests have checked */
	const marks = { output: 0, event: 0 };

	// A bot that can't start (a failing beforeStart, a crash at startup) fails every test of
	// the file with that error: vitest would report a failing beforeAll's tests as skipped.
	let startError: unknown;
	beforeAll(async () => {
		try {
			if (share) {
				// the timer scale is the file's own on a shared bot: it starts unscaled
				const { timerScale, ...startOpts } = botOpts;
				const s = await sharedBot(sharedKey(startOpts), startOpts);
				s.bot.setTimerScale(timerScale ?? 1);
				s.discord.beginScope();
				ctx.discord = s.discord;
				bot = s.bot;
				ctx.bot = fileView(s.bot);
			} else {
				ctx.discord = await FakeDiscord.start();
				if (opts.shards) ctx.discord.recommendedShards = opts.shards;
				bot = ctx.bot = await startBot(ctx.discord, botOpts);
			}
			const started = bot;
			await seed?.((sql, bindings) => started.query(sql, bindings));
			marks.output = bot.output().length;
			marks.event = bot.events().length;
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
		if (test.task.result?.state === "fail" && bot)
			printOutput(bot, marks, test.task.name);
		if (bot) checkBot(bot, marks, ctx.discord);
		if (ctx.discord) checkDiscord(ctx.discord);
	});

	afterAll(async () => {
		if (share) {
			// the next file starts on a bot done with this one's work
			if (ctx.discord) await waitForBot(ctx.discord, { maxMs: 5000 });
			ctx.discord?.resetBetweenFiles();
			return;
		}
		await bot?.stop();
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

/**
 * A file's view of a shared bot: its events and output from when the file started, so
 * marks and searches don't see earlier files'. A wait for an event with no `from` still
 * looks at every event since the bot started (its ready and slash command sync), as with a
 * bot of the file's own; with one, `from` counts from the file's start, as events() does.
 */
function fileView(bot: BotProcess): BotProcess {
	const from = {
		event: bot.events().length,
		output: bot.output().length,
		edgeOutput: bot.edgeOutput().length,
	};
	const events: BotProcess["events"] = () => bot.events().slice(from.event);
	const output: BotProcess["output"] = () => bot.output().slice(from.output);
	const edgeOutput: BotProcess["edgeOutput"] = () =>
		bot.edgeOutput().slice(from.edgeOutput);
	const waitForEvent: BotProcess["waitForEvent"] = (match, waitOpts = {}) =>
		bot.waitForEvent(
			match,
			waitOpts.from === undefined
				? waitOpts
				: { ...waitOpts, from: from.event + waitOpts.from },
		);
	return new Proxy(bot, {
		get(target, key) {
			switch (key) {
				case "events":
					return events;
				case "output":
					return output;
				case "edgeOutput":
					return edgeOutput;
				case "waitForEvent":
					return waitForEvent;
				default:
					return Reflect.get(target, key);
			}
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
	discord: FakeDiscord,
): void {
	const output = bot.output();
	// error-level lines (journald priority 0-3): unhandled rejections, failed
	// handlers, the bot's own test-only assertions; not those about another file's guild
	// (a shared bot's leftover work for an earlier file)
	const errors = output
		.slice(marks.output)
		.split("\n")
		.filter(
			(l) =>
				/^<[0-3]>/.test(l) && discord.inScope(guildOfLine(l, discord)),
		);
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

/** The guild a log line names (its guild= field, or its channel='s), if any. */
function guildOfLine(line: string, discord: FakeDiscord): string | undefined {
	const guild = /\bguild=(\d+)/.exec(line)?.[1];
	if (guild !== undefined) return guild;
	const channel = /\bchannel=(\d+)/.exec(line)?.[1];
	return channel === undefined ? undefined : discord.guildOfChannel(channel);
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
