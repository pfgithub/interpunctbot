// Downloads a file with a size limit and a timeout: a file bigger than the bot could send
// on, or a server that stalls, doesn't hold the bot's memory or the command.

/**
 * The body of a GET, or "too large" past `maxBytes` (said by its Content-Length, or found
 * while reading). A status other than 2xx throws; so does `timeoutMs` passing (an
 * AbortSignal timeout).
 */
export async function fetchBytes(
	url: string,
	opts: { maxBytes: number; timeoutMs: number },
): Promise<Uint8Array | "too large"> {
	const res = await fetch(url, {
		signal: AbortSignal.timeout(opts.timeoutMs),
	});
	if (!res.ok) throw new Error(`download: HTTP ${res.status}`);
	const declared = Number(res.headers.get("content-length") ?? NaN);
	if (declared > opts.maxBytes) {
		await res.body?.cancel();
		return "too large";
	}
	const chunks: Uint8Array[] = [];
	let size = 0;
	// fetch bodies are bytes (its stream type says any here)
	const reader: ReadableStreamDefaultReader<Uint8Array> | undefined =
		res.body?.getReader();
	for (;;) {
		const next = await reader?.read();
		if (!next || next.done) break;
		size += next.value.length;
		if (size > opts.maxBytes) {
			await reader?.cancel().catch(() => {});
			return "too large";
		}
		chunks.push(next.value);
	}
	const out = new Uint8Array(size);
	let at = 0;
	for (const c of chunks) {
		out.set(c, at);
		at += c.length;
	}
	return out;
}
