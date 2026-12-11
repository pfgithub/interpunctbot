import { reportError } from "../fancy/lib/report_error";
import { log } from "../log";

export let serverStartTime = 0;

export const production = process.env.NODE_ENV === "production";

export type ErrorWithID = Error & { errorCode: string };

export function wrapErrorAddID(error: Error): ErrorWithID {
	if (typeof error !== "object")
		error = new Error("primitive error: " + error);
	(error as ErrorWithID).errorCode = Math.floor(
		Math.random() * 1000000000000000,
	).toString(36);
	return error as ErrorWithID;
}

export async function ilt<T>(
	v: Promise<T> /*, reason: string (added to error message)*/,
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
			void reportILTFailure(ewid, new Error(reason));
		}
		return { error: ewid, result: undefined };
	}
	return { result, error: undefined };
}

export function perr(
	v: Promise<unknown> /*, reason: string (added to error message)*/,
	reason: string | false,
): void {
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

export async function reportILTFailure(
	message: ErrorWithID,
	reason: Error,
): Promise<void> {
	// `reason` is a code-defined description like "running command help".
	reportError("0", "ilt", message, { route: reason.message });
}

/** Records when the bot became ready (the uptime in `ip!stats`). */
export function markServerStart(): void {
	serverStartTime = new Date().getTime();
}
