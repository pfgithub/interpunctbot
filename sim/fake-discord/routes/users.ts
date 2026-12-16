// Users by id, and refreshing signed attachment links.

import type { FakeDiscord } from "../../fake-discord.ts";
import { DiscordError } from "../protocol.ts";

export function userRoutes(fake: FakeDiscord): void {
	// a user by id
	fake.route("GET /users/:user", ({ params }) => {
		if (params.user === fake.botUser.id)
			return { status: 200, body: fake.botUser };
		return { status: 200, body: memberUserOr404(fake, params.user) };
	});

	// signed attachment links: the fake's links don't expire, so a refresh gives them back
	fake.route("POST /attachments/refresh-urls", ({ body }) => {
		const urls: unknown = body?.attachment_urls;
		if (!Array.isArray(urls))
			throw new DiscordError(400, 50035, "Invalid Form Body");
		return {
			status: 200,
			body: {
				refreshed_urls: urls.map((u) => ({
					original: u,
					refreshed: u,
				})),
			},
		};
	});
}

/** A user who is a member of one of the fake's guilds; Unknown User otherwise. */
export function memberUserOr404(fake: FakeDiscord, id: string) {
	for (const g of fake.guilds.values()) {
		const user = g.members.get(id)?.user;
		if (user) return user;
	}
	throw new DiscordError(404, 10013, "Unknown User");
}
