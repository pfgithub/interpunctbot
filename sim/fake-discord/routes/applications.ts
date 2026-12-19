// The application: the gateway's URL, global slash commands, and the app's own emojis.

import type { FakeDiscord } from "../../fake-discord.ts";
import { snowflake } from "../world.ts";
import { DiscordError } from "../protocol.ts";

export function applicationRoutes(fake: FakeDiscord): void {
	fake.routeOutsideTable("GET /gateway/bot", () => ({
		status: 200,
		body: {
			url: fake.baseUrl.replace("http", "ws") + "/gateway",
			shards: fake.recommendedShards,
			session_start_limit: {
				total: 1000,
				remaining: 1000,
				reset_after: 0,
				max_concurrency: 1,
			},
		},
	}));

	// application commands (global). Stored so a second boot sees them.
	const commands = fake.registeredCommands;
	fake.route("GET /applications/:app/commands", () => ({
		status: 200,
		body: [...commands.values()],
	}));
	fake.route("POST /applications/:app/commands", ({ body }) => {
		// names are unique within a type: a slash command, a message or a user command
		const existing = [...commands.values()].find(
			(c) => c.name === body.name && (c.type ?? 1) === (body.type ?? 1),
		);
		const cmd = {
			...body,
			id: existing?.id ?? snowflake(),
			application_id: fake.applicationId,
			version: snowflake(),
		};
		commands.set(cmd.id, cmd);
		return { status: existing ? 200 : 201, body: cmd };
	});
	fake.route("DELETE /applications/:app/commands/:command", ({ params }) => {
		commands.delete(params.command);
		return { status: 204 };
	});

	// the application and its own emojis (src/bot/framework/app-emojis.ts; the tests' bots skip
	// loading them, the demo doesn't)
	fake.route("GET /applications/@me", () => ({
		status: 200,
		body: {
			id: fake.applicationId,
			name: fake.botUser.username,
			bot: fake.botUser,
		},
	}));
	const appEmojis = new Map<string, { id: string; name: string }>();
	fake.route("GET /applications/:app/emojis", () => ({
		status: 200,
		body: { items: [...appEmojis.values()] },
	}));
	fake.route("POST /applications/:app/emojis", ({ body }) => {
		if (typeof body?.name !== "string" || typeof body?.image !== "string")
			throw new DiscordError(400, 50035, "Invalid Form Body");
		const emoji = { id: snowflake(), name: body.name as string };
		appEmojis.set(emoji.id, emoji);
		return { status: 201, body: { ...emoji, animated: false } };
	});
	fake.route("DELETE /applications/:app/emojis/:emoji", ({ params }) => {
		if (!appEmojis.delete(params.emoji))
			throw new DiscordError(404, 10014, "Unknown Emoji");
		return { status: 204 };
	});
}
