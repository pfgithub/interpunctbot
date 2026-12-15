// src/bot/activity.ts: the server count posted to the bot listings.

import { afterEach, beforeEach, expect, test, vi } from "vitest";

const logged: { level: string; event: string; fields?: object }[] = [];
vi.mock("../../src/observability/log", () => ({
	logger: () => ({
		error: (event: string, fields?: object) =>
			logged.push({ level: "error", event, fields }),
		warn: (event: string, fields?: object) =>
			logged.push({ level: "warn", event, fields }),
		info: (event: string, fields?: object) =>
			logged.push({ level: "info", event, fields }),
		debug: () => {},
	}),
}));
vi.mock("../../src/config", () => ({
	listingToken: (site: string) => "token-" + site,
}));

const { updateActivity } = await import("../../src/bot/activity");

const bot = {
	gateway: { shardIds: [], send: () => {} },
	guildState: { botUserId: "1" },
	processStats: { totalGuildCount: () => Promise.resolve(5) },
} as unknown as Parameters<typeof updateActivity>[0];

beforeEach(() => {
	logged.length = 0;
});
afterEach(() => {
	vi.unstubAllGlobals();
});

test("KNOWN BUG: a listing that throws stops the next one's post", async () => {
	const posted: string[] = [];
	vi.stubGlobal("fetch", (url: string) => {
		posted.push(url);
		return url.includes("bots.gg")
			? Promise.reject(new Error("offline"))
			: Promise.resolve(new Response("", { status: 200 }));
	});
	await expect(updateActivity(bot)).rejects.toThrow("offline");
	expect(posted).toEqual(["https://discord.bots.gg/api/v1/bots/1/stats"]);
});

test("KNOWN BUG: a listing's error answer is logged as posted, at info", async () => {
	vi.stubGlobal("fetch", () =>
		Promise.resolve(new Response("", { status: 401 })),
	);
	await updateActivity(bot);
	expect(logged).toContainEqual({
		level: "info",
		event: "server count posted",
		fields: { site: "top.gg", status: 401 },
	});
});
