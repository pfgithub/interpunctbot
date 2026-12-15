// The REST routes scenario tests most often look for in `discord.calls`, by a short name.

import type { FakeRoute } from "./fake-discord";

export const ROUTES = {
	postMessage: "POST /channels/:channel/messages",
	editMessage: "PATCH /channels/:channel/messages/:message",
	deleteMessage: "DELETE /channels/:channel/messages/:message",
	callback: "POST /interactions/:interaction/:token/callback",
	putRole: "PUT /guilds/:guild/members/:user/roles/:role",
} as const satisfies { [name: string]: FakeRoute };
