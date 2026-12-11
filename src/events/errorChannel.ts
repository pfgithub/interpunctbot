import { core, guildState } from "../bot/connection";
import { globalConfig } from "../config";
import { log } from "../log";
import type { ErrorWithID } from "../lib/errors";

export function logError(
	message: Error,
	_atEveryone = true,
	additionalDetails?: Error,
): void {
	void (async () => {
		const finalMsg = `ERROR CODE: \`${
			(message as ErrorWithID).errorCode
		}\`!!. ${
			additionalDetails
				? `Details: ${additionalDetails.toString()}

**Stacktrace**:
\`\`\`
${additionalDetails.stack || "errno"}
\`\`\``
				: ""
		}

There was an error

**Stacktrace**:
\`\`\`
${message.stack || "errno"}
\`\`\`
`;
		await sendMessageToErrorReportingChannel(finalMsg);
	})();
}

export async function sendMessageToErrorReportingChannel(
	message: string,
): Promise<void> {
	// !!!! SHARDING: this does not work with sharding
	log.error(message);

	// const serverID = globalConfig.errorReporting?.server; // this could be used to make sure this is the right shard. right now error reporting will not yet work across shards. or it could just be unused and channelid could be used for shards.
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
		// process.exit(1); // if an error message failed to report, it is likely the bot can no longer reach discord or something else bad happened
	}
}
