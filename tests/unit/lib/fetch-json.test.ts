// src/lib/fetch-json.ts: a GET of a JSON API, with the interpolated values URL-encoded.

import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson } from "../../../src/lib/fetch-json";

afterEach(() => vi.unstubAllGlobals());

/** Answers every fetch with `status` and `body`; returns the URLs fetched. */
function stubFetch(status: number, body: unknown): string[] {
	const urls: string[] = [];
	vi.stubGlobal("fetch", async (url: string) => {
		urls.push(url);
		return new Response(JSON.stringify(body), {
			status,
			statusText: status === 200 ? "OK" : "Not Found",
		});
	});
	return urls;
}

describe("fetchJson", () => {
	it("encodes each interpolated value and returns the parsed body", async () => {
		const urls = stubFetch(200, { data: [1] });
		const game = "a b/c&d";
		const res = await fetchJson<{
			data: number[];
		}>`https://example.com/api/games/${game}?embed=${"x"}`;
		expect(res).toEqual({ data: [1] });
		expect(urls).toEqual([
			"https://example.com/api/games/a%20b%2Fc%26d?embed=x",
		]);
	});

	it("throws on a status other than 2xx, with the status", async () => {
		stubFetch(404, {});
		await expect(fetchJson`https://example.com/api/${"x"}`).rejects.toThrow(
			"fetchJson: 404 Not Found for https://example.com/api/…",
		);
	});

	it("leaves the interpolated values out of the error's message: they can be what someone typed", async () => {
		stubFetch(404, {});
		await expect(
			fetchJson`https://example.com/api/games?abbreviation=${"typed by someone"}`,
		).rejects.toThrow(
			"fetchJson: 404 Not Found for https://example.com/api/games?abbreviation=…",
		);
	});
});
