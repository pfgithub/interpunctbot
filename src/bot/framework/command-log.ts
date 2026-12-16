// The command log: one journal line per command a user runs.

import { logger } from "../../observability/log";

const commandLog = logger("commands");

/**
 * One short line per command: ids and the matched command ("help", "/slash path",
 * "unknown"), never the message content. `guild` is absent in DMs.
 */
export function logCommand(fields: {
	guild: string | undefined;
	channel: string | undefined;
	user: string | undefined;
	command: string;
}): void {
	commandLog.info("run", fields);
}
