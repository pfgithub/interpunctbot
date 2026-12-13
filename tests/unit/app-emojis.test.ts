import { describe, expect, it } from "vitest";
import type { REST } from "@discordjs/rest";
import * as d from "discord-api-types/v10";
import { fromGateway, swapEmojisIn, syncAppEmojis } from "../../src/appEmojis";

type Sent = { fullRoute: string; method: string; body?: unknown };

/** A REST client that answers the emoji list and echoes everything else. */
function fakeRest(): { rest: REST; sent: Sent[] } {
	const sent: Sent[] = [];
	const rest = {
		request: async (o: Sent) => {
			sent.push(o);
			if (o.fullRoute.endsWith("/emojis"))
				return {
					items: [
						{
							id: "1300000000000000900",
							name: "success",
							animated: false,
						},
						{
							id: "1300000000000000901",
							name: "loading",
							animated: true,
						},
					],
				};
			return o.body;
		},
		get(fullRoute: string) {
			return this.request({ fullRoute, method: "GET" });
		},
		put(fullRoute: string) {
			return this.request({ fullRoute, method: "PUT" });
		},
		post(fullRoute: string, o: { body?: unknown } = {}) {
			return this.request({ fullRoute, method: "POST", ...o });
		},
	};
	return { rest: rest as unknown as REST, sent };
}

describe("application emojis", () => {
	it("send the application's copy and read back the old emoji", async () => {
		const { rest, sent } = fakeRest();
		// nothing synced yet: sent as written
		swapEmojisIn(rest);
		expect(
			await rest.post("/channels/1/messages", {
				body: { content: "<:success:508840840416854026> ok" },
			}),
		).toEqual({ content: "<:success:508840840416854026> ok" });

		// no pictures in the repo here, so nothing is uploaded; the two names are used
		await syncAppEmojis(rest, "app", true);
		expect(sent.filter((s) => s.method === "POST")).toHaveLength(1);

		const body = {
			content:
				"<:success:508840840416854026> <a:loading:682804438783492139> <:x:123456789012345678>",
			components: [
				{ emoji: { id: "508840840416854026", name: "success" } },
				{ emoji: { name: "🎫" } },
			],
		};
		const echoed = await rest.post("/channels/1/messages", { body });
		const out = sent.at(-1)!.body;
		expect(out).toEqual({
			content:
				"<:success:1300000000000000900> <a:loading:1300000000000000901> <:x:123456789012345678>",
			components: [
				{
					emoji: {
						id: "1300000000000000900",
						name: "success",
						animated: false,
					},
				},
				{ emoji: { name: "🎫" } },
			],
		});
		// what comes back has the old ids again
		expect(echoed).toEqual({
			...body,
			components: [
				{
					emoji: {
						id: "508840840416854026",
						name: "success",
						animated: false,
					},
				},
				{ emoji: { name: "🎫" } },
			],
		});

		await rest.put(
			"/channels/1/messages/2/reactions/success%3A508840840416854026/@me",
		);
		expect(sent.at(-1)!.fullRoute).toBe(
			"/channels/1/messages/2/reactions/success%3A1300000000000000900/@me",
		);

		const event = {
			t: d.GatewayDispatchEvents.MessageCreate,
			op: 0,
			s: 1,
			d: { content: "<:success:1300000000000000900>" },
		} as unknown as d.GatewayDispatchPayload;
		expect((fromGateway(event).d as { content: string }).content).toBe(
			"<:success:508840840416854026>",
		);
	});
});
