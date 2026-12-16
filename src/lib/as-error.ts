// A thrown value as an Error, for code that reports or settles what it caught.

/**
 * An Error as it is; anything else wrapped in one, with what was thrown as its `cause`
 * (an object's JSON, cut short, is in the message).
 */
export function asError(thrown: unknown): Error {
	if (thrown instanceof Error) return thrown;
	if (thrown == null || typeof thrown !== "object")
		return new Error("primitive error: " + String(thrown));
	let shown: string;
	try {
		shown = JSON.stringify(thrown).slice(0, 200);
	} catch {
		// a cycle, or a toJSON that throws
		shown = Object.prototype.toString.call(thrown);
	}
	return new Error("non-Error object: " + shown, { cause: thrown });
}

/** What was thrown, as text: an Error's message, anything else as String() gives it. */
export function errorMessage(thrown: unknown): string {
	return thrown instanceof Error ? thrown.message : String(thrown);
}
