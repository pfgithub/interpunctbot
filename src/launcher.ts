// The bot's launcher (nix/module.nix runs it as interpunct.service): starts
// INTERPUNCT_BOT_PROCESSES bot processes (default 1), each with INTERPUNCT_BOT_PROCESS=i/n so it
// gets the shards with id % n == i from the edge (src/edge, which holds the token and runs the
// shards), and restarts any that exits. It also answers ip!stats across the processes
// (src/observability/stats-ipc.ts).
import { fork, type ChildProcess } from "child_process";
import { appPath } from "./paths";
import { botProcessFlags } from "./launcher-flags";
import { logger, setLogProcess } from "./observability/log";
import { env } from "./env";
import { logUnhandledRejections, onShutdown } from "./lib/shutdown";
import { createStatsCollector } from "./observability/stats-ipc";
import { SECOND } from "./lib/time-units";

const log = logger("launcher");

/** How long after a bot process exits the launcher starts it again. */
const RESTART_DELAY_MS = 5 * SECOND;
/**
 * How long the launcher waits for its bot processes to stop before it exits anyway (each
 * takes at most 10 s; systemd's TimeoutStopSec is 30 s).
 */
const STOP_TIMEOUT_MS = 20 * SECOND;

function main(): void {
	const execArgv = botProcessFlags(process.execArgv);

	setLogProcess("launcher");

	if (!env.edgeSocketDir) {
		throw new Error(
			"INTERPUNCT_EDGE_SOCKET_DIR is not set: the bot runs behind the edge (src/edge)",
		);
	}

	const count = env.botProcesses;
	/** The running bot processes, by index. */
	const botProcesses = new Map<number, ChildProcess>();
	const stats = createStatsCollector(botProcesses);
	let stopping = false;
	const start = (index: number) => {
		const child = fork(appPath("built/src/bot/main.js"), [], {
			execArgv,
			env: {
				// the launcher's environment, passed on (src/env.ts reads it in each process)
				// eslint-disable-next-line no-restricted-properties
				...process.env,
				INTERPUNCT_BOT_PROCESS: `${index}/${count}`,
			},
		});
		botProcesses.set(index, child);
		log.info("started a bot process", { bot_process: index, of: count });
		stats.listen(index, child);
		child.on("exit", (code) => {
			if (botProcesses.get(index) === child) botProcesses.delete(index);
			if (stopping) return;
			log.error("a bot process exited", { bot_process: index, code });
			setTimeout(() => {
				if (!stopping) start(index);
			}, RESTART_DELAY_MS);
		});
	};
	for (let i = 0; i < count; i++) start(i);
	logUnhandledRejections();
	// the bot processes get the signal too (systemd signals the whole service); pass it on for
	// a launcher run by hand, and exit once they all have (each takes at most 10 s)
	onShutdown(
		"launcher",
		() =>
			new Promise<void>((resolve) => {
				stopping = true;
				if (!botProcesses.size) return resolve();
				for (const c of botProcesses.values()) {
					c.on("exit", () => {
						if (!botProcesses.size) resolve();
					});
					c.kill("SIGTERM");
				}
			}),
		STOP_TIMEOUT_MS,
	);
}

main();
