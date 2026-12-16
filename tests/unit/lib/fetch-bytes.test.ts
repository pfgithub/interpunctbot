// src/lib/fetch-bytes.ts: a download with a size limit and a timeout.

import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { fetchBytes } from "../../../src/lib/fetch-bytes";

/** A server answering every GET with `handle`; its URL to `fn`. */
async function serve<T>(
	handle: http.RequestListener,
	fn: (url: string) => Promise<T>,
): Promise<T> {
	const server = http.createServer(handle);
	await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
	try {
		const { port } = server.address() as AddressInfo;
		return await fn(`http://127.0.0.1:${port}/f`);
	} finally {
		server.closeAllConnections();
		await new Promise((r) => server.close(r));
	}
}

describe("fetchBytes", () => {
	it("gives the body up to the limit", async () => {
		await serve(
			(_q, res) => res.end("hello"),
			async (url) =>
				expect(
					await fetchBytes(url, { maxBytes: 5, timeoutMs: 5000 }),
				).toEqual(new Uint8Array(Buffer.from("hello"))),
		);
	});

	it("is too large past the limit: by its Content-Length, or as it's read", async () => {
		await serve(
			(_q, res) => res.end("hello!"),
			async (url) =>
				expect(
					await fetchBytes(url, { maxBytes: 5, timeoutMs: 5000 }),
				).toBe("too large"),
		);
		// no Content-Length: chunked, counted while reading
		await serve(
			(_q, res) => {
				res.write("abc");
				res.end("def");
			},
			async (url) =>
				expect(
					await fetchBytes(url, { maxBytes: 5, timeoutMs: 5000 }),
				).toBe("too large"),
		);
	});

	it("throws on an error status, and when the server stalls past the timeout", async () => {
		await serve(
			(_q, res) => {
				res.statusCode = 404;
				res.end();
			},
			async (url) =>
				await expect(
					fetchBytes(url, { maxBytes: 5, timeoutMs: 5000 }),
				).rejects.toThrow("download: HTTP 404"),
		);
		await serve(
			() => {
				// never answers
			},
			async (url) =>
				await expect(
					fetchBytes(url, { maxBytes: 5, timeoutMs: 100 }),
				).rejects.toThrow(),
		);
	});
});
