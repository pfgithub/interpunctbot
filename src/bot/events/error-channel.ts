import { core, guildState } from "../connection";
import { globalConfig } from "../../config";
import { log } from "../../observability/log";
import type { ErrorWithID } from "../../lib/errors";

/**
 * Logs an error and posts it with its stack to the error reporting channel (config
 * `errorReporting.channel`), from the bot process whose shards have that channel.
 */
export function logError(message: Error): void {
	const finalMsg = `ERROR CODE: \`${(message as ErrorWithID).errorCode}\`!!. 

There was an error

**Stacktrace**:
\`\`\`
${message.stack || "errno"}
\`\`\`
`;
	void sendMessageToErrorReportingChannel(finalMsg);
}

async function sendMessageToErrorReportingChannel(
	message: string,
): Promise<void> {
	log.error(message);

	const channelID = globalConfig.errorReporting?.channel;

	if (!channelID) {
		log.warn(
			"error reporting channel not configured; the report above was not sent",
		);
		return;
	}

	try {
		// only the process whose shard has the channel's guild sends
		if (!guildState.channel(channelID))
			throw new Error("the channel isn't on this process's shards");
		await core.api.channels.createMessage(channelID, {
			content: message,
			allowed_mentions: { parse: [] },
		});
	} catch (e) {
		log.warn("could not send to the error reporting channel", { err: e });
	}
}
