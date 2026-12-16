// The fake Discord answers every route of the bot's route table (src/edge-protocol/discord-routes.ts),
// and nothing else but the edge's own call and the table routes' special cases
// (FakeDiscord.routeOutsideTable).

import { describe, expect, it } from "vitest";
import { FakeDiscord } from "../../harness/fake-discord";
import { DISCORD_ROUTES } from "../../../src/edge-protocol/discord-routes";

describe("the fake Discord's routes", () => {
	it("answer every route the bot may call", () => {
		const answered = new Set<string>(new FakeDiscord().answeredRoutes());
		const missing = Object.keys(DISCORD_ROUTES).filter(
			(key) => !answered.has(key),
		);
		expect(missing).toEqual([]);
	});

	it("answer only those, the edge's GET /gateway/bot and @original", () => {
		const table = new Set(Object.keys(DISCORD_ROUTES));
		expect(
			new FakeDiscord().answeredRoutes().filter((key) => !table.has(key)),
		).toEqual([
			"GET /gateway/bot",
			"PATCH /webhooks/:app/:token/messages/@original",
			"DELETE /webhooks/:app/:token/messages/@original",
		]);
	});
});
