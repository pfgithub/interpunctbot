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
}

/** A user who is a member of one of the fake's guilds; Unknown User otherwise. */
export function memberUserOr404(fake: FakeDiscord, id: string) {
	for (const g of fake.guilds.values()) {
		const user = g.members.get(id)?.user;
		if (user) return user;
	}
	throw new DiscordError(404, 10013, "Unknown User");
}
