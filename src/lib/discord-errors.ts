// Discord's REST errors: the JSON error code a failed call carries (DiscordAPIError's `code`).

/** Discord's JSON error code (e.g. 10008 Unknown Message), if `e` is a Discord API error. */
export function discordErrorCode(e: unknown): number | undefined {
	if (typeof e !== "object" || e == null || !("code" in e)) return undefined;
	return typeof e.code === "number" ? e.code : undefined;
}
