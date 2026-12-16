// The fake Discord answers every route of the bot's route table (src/edge-protocol/discord-routes.ts),
// and nothing else but the edge's own call and the table routes' special cases
// (FakeDiscord.routeOutsideTable); and what it keeps of a message the bot sends.

import { afterEach, describe, expect, it } from "vitest";
import { FakeDiscord } from "../../../../sim/fake-discord";
import { DISCORD_ROUTES } from "../../../../src/edge-protocol/discord-routes";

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

describe("the fake Discord's messages", () => {
	let discord: FakeDiscord | undefined;
	afterEach(async () => {
		await discord?.stop();
		discord = undefined;
	});

	it("a poll sent with a message is stored on it", async () => {
		const d = (discord = await FakeDiscord.start());
		const guild = d.createGuild();
		const general = guild.addChannel("general");
		const poll = {
			question: { text: "Lunch?" },
			answers: [{ poll_media: { text: "Pizza" } }],
		};
		const res = await fetch(
			`${d.apiUrl}/v10/channels/${general.id}/messages`,
			{
				method: "POST",
				headers: {
					"content-type": "application/json",
					authorization: `Bot ${d.token}`,
				},
				body: JSON.stringify({ poll }),
			},
		);
		const body = (await res.json()) as { id: string };
		expect(d.messages.get(body.id)!.poll).toEqual(poll);
	});
});
