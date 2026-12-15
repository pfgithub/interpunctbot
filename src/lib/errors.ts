import { reportError } from "../observability/report-error";
import { log } from "../observability/log";
import { env } from "../env";

export let serverStartTime = 0;

export const production = env.production;

/** An error with a random code, which a user can quote and the logs can be searched for. */
export type ErrorWithID = Error & { errorCode: string };

function wrapErrorAddID(error: Error): ErrorWithID {
	if (error == null || typeof error !== "object")
		error = new Error("primitive error: " + String(error));
	(error as ErrorWithID).errorCode = Math.floor(
		Math.random() * 1000000000000000,
	).toString(36);
	return error as ErrorWithID;
}

/**
 * Awaits `v` and returns its result or its error (with an id) instead of throwing. With a
 * `reason` (a code-defined description like "activity update"), an error is also reported.
 */
export async function ilt<T>(
	v: Promise<T>,
	reason: string | false,
): Promise<
	{ error: ErrorWithID; result: undefined } | { error: undefined; result: T }
> {
	let result: T;
	try {
		result = await v;
	} catch (error) {
		const ewid = wrapErrorAddID(error as Error);
		if (typeof reason === "string") {
			reportILTFailure(ewid, reason);
		}
		return { error: ewid, result: undefined };
	}
	return { result, error: undefined };
}

/** Runs `v` in the background: as ilt, without waiting for it. */
export function perr(v: Promise<unknown>, reason: string | false): void {
	void ilt(v, reason);
}

export function assertNever(value: never): never {
	throw new Error("Never! " + JSON.stringify(value));
}

/**
 * One short line per command. Never the message content: only ids and the
 * matched command name (or "unknown"/"/slashname").
 */
export function logCommand(
	guild_id: string | undefined,
	channel_id: string | undefined,
	author_id: string | undefined,
	route: string,
): void {
	log.info(
		`[cmd] guild=${guild_id || "DM"} channel=${channel_id ?? "-"} user=${author_id ?? "-"} route=${JSON.stringify(route)}`,
	);
}

function reportILTFailure(error: ErrorWithID, reason: string): void {
	reportError("0", "ilt", error, { route: reason });
}

/** Records when the bot became ready (the uptime in `ip!stats`). */
export function markServerStart(): void {
	serverStartTime = new Date().getTime();
}
