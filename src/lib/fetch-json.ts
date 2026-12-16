import { SECOND } from "./time-units";

/** How long an API may take to answer. */
const TIMEOUT_MS = 10 * SECOND;

/**
 * GETs a JSON API: fetchJson`https://example.com/x?q=${value}` encodes the interpolated
 * values for a URL. A status other than 2xx throws, with the status and the URL in the
 * message, each interpolated value shown as "…": a value can be what someone typed, and the
 * error may be stored as an error report. An answer that takes more than 10 seconds throws
 * too.
 */
export async function fetchJson<T>(
	strings: TemplateStringsArray,
	...values: string[]
): Promise<T> {
	let url = "";
	strings.forEach((str, i) => {
		url += str;
		if (values[i]) url += encodeURIComponent(values[i]);
	});
	// an API that stalls fails the command instead of holding it
	const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!res.ok)
		throw new Error(
			`fetchJson: ${res.status} ${res.statusText} for ${strings.join("…")}`,
		);
	return (await res.json()) as T;
}
