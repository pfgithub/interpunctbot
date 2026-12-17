// Builds the bot, with the features only tests give it (tsconfig.test-build.json), once
// before the scenario tests run them against built/; afterwards, cleans up after the bots
// the workers shared between their files (shared-bots.ts).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { removeConfigDir } from "../../sim/start-bot/config";
import { COVERAGE_DIR } from "../../sim/start-bot/coverage";
import { SHARED_BOTS_ENV, type SharedBotLeftovers } from "./shared-bots";

export default function setup(): () => Promise<void> {
	const root = path.resolve(__dirname, "../..");
	// npm run coverage: start from an empty directory for the bot processes' coverage
	if (process.env.BOT_COVERAGE_DIR) {
		const dir = path.resolve(root, process.env.BOT_COVERAGE_DIR);
		fs.rmSync(dir, { recursive: true, force: true });
		fs.mkdirSync(dir, { recursive: true });
	}
	const shared = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-shared-"));
	process.env[SHARED_BOTS_ENV] = shared;
	// SKIP_BUILD=1 when several test runs share one build (e.g. running files in parallel shells)
	if (!process.env.SKIP_BUILD)
		execFileSync(
			process.execPath,
			[
				path.join(root, "node_modules/typescript/bin/tsc"),
				"-p",
				path.join(root, "tsconfig.test-build.json"),
			],
			{
				cwd: root,
				stdio: "inherit",
			},
		);
	return () => cleanUpShared(shared);
}

/** Waits for the shared bots to stop, then removes their config dirs and databases. */
async function cleanUpShared(dir: string): Promise<void> {
	for (const file of fs.readdirSync(dir)) {
		const left = JSON.parse(
			fs.readFileSync(path.join(dir, file), "utf8"),
		) as SharedBotLeftovers;
		// writing V8 coverage on exit takes a while
		await gone(left.pids, COVERAGE_DIR ? 30_000 : 3000);
		await removeConfigDir(left.configDir, left.db);
	}
	fs.rmSync(dir, { recursive: true, force: true });
}

/** Waits until the processes have exited; kills those still there after `ms`. */
async function gone(pids: number[], ms: number): Promise<void> {
	const alive = (pid: number) => {
		try {
			process.kill(pid, 0);
		} catch {
			return false;
		}
		// an exited process nobody has reaped yet (its parent, the worker, is gone) is a zombie
		try {
			const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
			return (
				stat.slice(
					stat.lastIndexOf(")") + 2,
					stat.lastIndexOf(")") + 3,
				) !== "Z"
			);
		} catch {
			return true;
		}
	};
	const end = Date.now() + ms;
	while (pids.some(alive) && Date.now() < end)
		await new Promise((r) => setTimeout(r, 20));
	for (const pid of pids.filter(alive)) process.kill(pid, "SIGKILL");
}
