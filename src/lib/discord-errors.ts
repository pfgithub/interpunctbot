// Discord's REST errors: the JSON error code a failed call carries (DiscordAPIError's `code`).

import { RESTJSONErrorCodes } from "discord-api-types/v10";

/** Discord's JSON error code (e.g. 10008 Unknown Message), if `e` is a Discord API error. */
export function discordErrorCode(e: unknown): number | undefined {
	if (typeof e !== "object" || e == null || !("code" in e)) return undefined;
	return typeof e.code === "number" ? e.code : undefined;
}

/** Errors a call on something that may be gone by now (a timed event's target) expects. */
const EXPECTED_CODES: ReadonlySet<number> = new Set([
	// the channel was deleted
	RESTJSONErrorCodes.UnknownChannel,
	// the message is already gone
	RESTJSONErrorCodes.UnknownMessage,
	// a reminder for a deleted account
	RESTJSONErrorCodes.UnknownUser,
	RESTJSONErrorCodes.ThisMessageWasAlreadyCrossposted,
	// the bot left the server or can't see the channel any more
	RESTJSONErrorCodes.MissingAccess,
	// a reminder to someone whose DMs are closed
	RESTJSONErrorCodes.CannotSendMessagesToThisUser,
	// the bot lost Manage Messages there (autodelete pauses itself,
	// src/bot/features/autodelete/pause.ts)
	RESTJSONErrorCodes.MissingPermissions,
]);

/** Whether `e` is a Discord error that a timed event expects and doesn't report. */
export function isExpectedDiscordError(e: unknown): boolean {
	const code = discordErrorCode(e);
	return code !== undefined && EXPECTED_CODES.has(code);
}
