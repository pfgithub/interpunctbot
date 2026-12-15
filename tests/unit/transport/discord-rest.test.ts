// src/transport/discord-rest.ts: a call goes to its route's path, with the params encoded the
// way Discord's routes write them, and a route outside the table doesn't compile.
import type { REST } from "@discordjs/rest";
import { expect, test } from "vitest";
import { DiscordRest } from "../../../src/transport/discord-rest";

function recording() {
	const requests: unknown[] = [];
	const rest = new DiscordRest({
		request: async (r: unknown) => {
			requests.push(r);
			return { id: "1" };
		},
	} as unknown as REST);
	return { rest, requests };
}

test("fills in the route's params", async () => {
	const { rest, requests } = recording();
	const sent = await rest.call("POST /channels/:channel/messages", {
		params: { channel: "10" },
		body: { content: "hi" },
	});
	expect(sent.id).toBe("1");
	await rest.call(
		"PUT /channels/:channel/messages/:message/reactions/:emoji/@me",
		{ params: { channel: "10", message: "20", emoji: "custom:30" } },
	);
	await rest.call(
		"PUT /channels/:channel/messages/:message/reactions/:emoji/@me",
		{
			params: { channel: "10", message: "20", emoji: "👍" },
		},
	);
	await rest.call("DELETE /webhooks/:app/:token/messages/:message", {
		params: { app: "1", token: "a.b_c-d", message: "@original" },
	});
	await rest.call("GET /channels/:channel/messages", {
		params: { channel: "10" },
		query: { limit: 5 },
	});
	expect(requests).toMatchObject([
		{
			method: "POST",
			fullRoute: "/channels/10/messages",
			body: { content: "hi" },
		},
		{
			method: "PUT",
			fullRoute: "/channels/10/messages/20/reactions/custom%3A30/@me",
		},
		{
			method: "PUT",
			fullRoute: "/channels/10/messages/20/reactions/%F0%9F%91%8D/@me",
		},
		{
			method: "DELETE",
			fullRoute: "/webhooks/1/a.b_c-d/messages/@original",
		},
		{ method: "GET", fullRoute: "/channels/10/messages" },
	]);
	expect(String((requests[4] as { query: URLSearchParams }).query)).toBe(
		"limit=5",
	);
});

test("only routes in the table, with their own params and body", () => {
	const { rest } = recording();
	// type checks only (never called)
	const unused = () => {
		// @ts-expect-error not a route in the table
		void rest.call("DELETE /guilds/:guild", { params: { guild: "1" } });
		void rest.call("GET /channels/:channel/messages/:message", {
			// @ts-expect-error the route has a :message param
			params: { channel: "1" },
		});
		void rest.call("POST /channels/:channel/messages", {
			params: { channel: "1" },
			// @ts-expect-error a message, not a channel edit
			body: { rate_limit_per_user: 5 },
		});
		// @ts-expect-error the edge's own call, not the bot's
		void rest.call("GET /gateway/bot", {});
	};
	expect(typeof unused).toBe("function");
});
