// The URLs of the bot's REST calls, made safe to check and forward: the route Discord sees
// has to be the route the policy (./policy.ts) checked. A path or query with a character an
// HTTP client may cut at or rewrite, an empty, "." or ".." segment, or an encoded "/" is
// refused, and the upstream URL is built from the checked path.

/**
 * A path of RFC 3986's path characters only (unreserved, percent-encoded, sub-delims, ":"
 * and "@"). Anything else ("#", "?", spaces, "\\", non-ASCII) an HTTP client may cut at
 * or rewrite, so Discord could see another route than the one checked.
 */
const PATH_CHARS = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=:@/]|%[0-9A-Fa-f]{2})*$/;

/**
 * The path without the API prefix and version ("/api/v10/channels/1/messages" →
 * "/channels/1/messages"), with "@" unescaped, or undefined for a malformed path.
 */
export function normalizePath(rawPath: string): string | undefined {
	if (!PATH_CHARS.test(rawPath)) return undefined;
	const p = rawPath
		.replace(/^\/api(?=\/)/, "")
		.replace(/^\/v\d+(?=\/)/, "")
		.replace(/%40/gi, "@");
	if (!p.startsWith("/")) return undefined;
	// every segment must decode to something without "/" and must not be "." or "..":
	// the route Discord sees has to be the route checked here
	for (const seg of p.split("/").slice(1)) {
		let decoded: string;
		try {
			decoded = decodeURIComponent(seg);
		} catch {
			return undefined;
		}
		if (
			decoded === "" ||
			decoded === "." ||
			decoded === ".." ||
			decoded.includes("/") ||
			decoded.includes("\\")
		)
			return undefined;
	}
	return p;
}

/** A request's path (with its /api prefix and version) and its query string, split. */
export function splitUrl(rawUrl: string): { rawPath: string; query: string } {
	const qIndex = rawUrl.indexOf("?");
	return qIndex >= 0
		? { rawPath: rawUrl.slice(0, qIndex), query: rawUrl.slice(qIndex) }
		: { rawPath: rawUrl, query: "" };
}

/** A query string of RFC 3986's query characters only: no "#" or anything a client rewrites. */
const QUERY_CHARS =
	/^(?:\?(?:[A-Za-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9A-Fa-f]{2})*)?$/;

/**
 * The URL a checked request goes to: the upstream, the API version the bot asked for, the
 * path the policy checked and the query. Undefined if a URL parser would read another
 * path from it (then Discord could see another route than the one checked).
 */
export function upstreamUrl(
	upstream: string,
	rawPath: string,
	path: string,
	query: string,
): string | undefined {
	if (!QUERY_CHARS.test(query)) return undefined;
	const version = /^(?:\/api)?(\/v\d+)(?=\/)/.exec(rawPath)?.[1] ?? "";
	const url = upstream + version + path + query;
	return new URL(url).pathname === new URL(upstream).pathname + version + path
		? url
		: undefined;
}
