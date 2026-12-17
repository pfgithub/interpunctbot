// The bots a vitest worker shares between its test files (useBot): one fake Discord and one
// bot for each set of options, started by the first file that asks for it and kept until the
// worker ends. Files run one at a time in a worker, each in guilds of its own, as servers
// share one bot in production.
//
// A worker that ends has no time to stop its bots (vitest kills it 500 ms after asking it to
// stop), so it asks them to stop and writes down what they leave behind; the global setup's
// teardown (global-setup.ts) waits for them and cleans up.

import fs from "node:fs";
import path from "node:path";
import { FakeDiscord } from "../../sim/fake-discord";
import {
	startBot,
	type BotOptions,
	type BotProcess,
} from "../../sim/start-bot";
import type { TestDb } from "../../sim/test-db";

/** The directory the global setup made for this run's shared bots (SHARED_BOTS_DIR). */
export const SHARED_BOTS_ENV = "INTERPUNCT_TEST_SHARED_BOTS";

/** What a shared bot leaves behind when its worker ends, for the teardown. */
export type SharedBotLeftovers = {
	pids: number[];
	configDir: string;
	db: TestDb;
};

type Shared = { discord: FakeDiscord; bot: BotProcess };
const shared = new Map<string, Promise<Shared>>();
/** The bots started, for stopping them when the worker ends. */
const started = new Set<Shared>();

/**
 * The worker's bot for `opts`, started if no file has started it yet (or if it has exited).
 * `key` names the options (sharedKey).
 */
export async function sharedBot(
	key: string,
	opts: BotOptions,
): Promise<Shared> {
	const running = await shared.get(key)?.catch(() => undefined);
	if (running && running.bot.proc.exitCode == null) return running;
	if (running) {
		started.delete(running);
		await running.bot.stop().catch(() => undefined);
		await running.discord.stop();
	}
	const starting = (async () => {
		const discord = await FakeDiscord.start();
		try {
			const s = { discord, bot: await startBot(discord, opts) };
			started.add(s);
			return s;
		} catch (e) {
			await discord.stop();
			throw e;
		}
	})();
	shared.set(key, starting);
	stopOnExit();
	return starting;
}

/** The options as a key: the same options in any order are the same bot. */
export function sharedKey(opts: BotOptions): string {
	const sorted = (v: unknown): unknown =>
		Array.isArray(v)
			? v.map(sorted)
			: v && typeof v === "object"
				? Object.fromEntries(
						Object.entries(v)
							.sort(([a], [b]) => (a < b ? -1 : 1))
							.map(([k, x]) => [k, sorted(x)]),
					)
				: v;
	return JSON.stringify(sorted(opts));
}

let installed = false;
/**
 * When the worker ends (vitest's SIGTERM, or any exit): ask each bot and edge to stop, and
 * write down what they leave for the teardown.
 */
function stopOnExit(): void {
	if (installed) return;
	installed = true;
	const dir = process.env[SHARED_BOTS_ENV];
	const stop = () => {
		for (const s of started) {
			const pids = [s.bot.proc.pid, s.bot.edge?.pid].filter(
				(p): p is number => p !== undefined,
			);
			for (const pid of pids) {
				try {
					process.kill(pid, "SIGTERM");
				} catch {
					// already gone
				}
			}
			if (dir)
				fs.writeFileSync(
					path.join(dir, `${process.pid}-${pids[0] ?? 0}.json`),
					JSON.stringify({
						pids,
						configDir: s.bot.configDir,
						db: s.bot.db,
					} satisfies SharedBotLeftovers),
				);
		}
		started.clear();
	};
	process.once("exit", stop);
	process.once("SIGTERM", () => process.exit(0));
}
