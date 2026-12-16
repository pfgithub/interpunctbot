// src/observability/bot-metrics.ts helpers that don't need a bot.

import { describe, expect, it } from "vitest";
import { routeTemplate } from "../../../src/observability/bot-metrics";

describe("routeTemplate", () => {
	it("is the route table's template, so ids, tokens and emoji never become labels", () => {
		expect(
			routeTemplate(
				"/channels/123456789012345678/messages/223456789012345678",
			),
		).toBe("/channels/:channel/messages/:message");
		expect(
			routeTemplate("/channels/1/messages/2/reactions/%F0%9F%91%8D/@me"),
		).toBe("/channels/:channel/messages/:message/reactions/:emoji/@me");
		expect(
			routeTemplate("/channels/1/messages/2/reactions/custom:999/123"),
		).toBe("/channels/:channel/messages/:message/reactions/:emoji/:user");
		expect(
			routeTemplate(
				"/interactions/1/aW50ZXJhY3Rpb246MTIzNDU2Nzg5/callback",
			),
		).toBe("/interactions/:interaction/:token/callback");
		expect(
			routeTemplate("/webhooks/1/some_Token-abc/messages/@original"),
		).toBe("/webhooks/:app/:token/messages/:message");
		expect(routeTemplate("/guilds/1/members/2/roles/3?reason=x")).toBe(
			"/guilds/:guild/members/:user/roles/:role",
		);
		expect(routeTemplate("/users/@me/channels")).toBe(
			"/users/@me/channels",
		);
	});
	it("is _unmatched for a route not in the table", () => {
		expect(routeTemplate("/guilds/1/Something-Odd")).toBe("_unmatched");
		expect(routeTemplate("/users/@me")).toBe("_unmatched");
	});
});
