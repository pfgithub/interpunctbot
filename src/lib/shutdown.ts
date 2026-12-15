// How a process stops, the same in the bot processes, the launcher and the edge: the first
// SIGTERM or SIGINT runs its stop function, and the process exits when that is done, or at
// the deadline if it hangs (systemd's TimeoutStopSec is 30 s). A second signal while it
// stops changes nothing. And an unhandled promise rejection is logged, never silent.

import { logger } from "../observability/log";

/**
 * On SIGTERM or SIGINT: run `stop` once (`name` is the area of its log lines), then exit with
 * code 0 (also when `stop` fails, which is logged), or exit at `timeoutMs` if it hasn't
 * finished.
 */
export function onShutdown(
	name: string,
	stop: (signal: NodeJS.Signals) => Promise<void> | void,
	timeoutMs: number,
): void {
	const log = logger(name);
	let stopping = false;
	const handler = (signal: NodeJS.Signals) => {
		if (stopping) return;
		stopping = true;
		log.info("stopping", { signal });
		setTimeout(() => {
			log.warn("still stopping at the deadline, exiting", {
				timeout_ms: timeoutMs,
			});
			process.exit(0);
		}, timeoutMs).unref();
		Promise.resolve()
			.then(() => stop(signal))
			.catch((e: unknown) => log.error("stopping failed", { err: e }))
			.finally(() => process.exit(0));
	};
	process.on("SIGTERM", handler);
	process.on("SIGINT", handler);
}

/** Log every unhandled promise rejection (and call `also`, e.g. to count it). */
export function logUnhandledRejections(also?: () => void): void {
	process.on("unhandledRejection", (reason: unknown) => {
		also?.();
		logger("process").error("unhandled rejection", { err: reason });
	});
}
