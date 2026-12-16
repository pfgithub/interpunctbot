// The REST routes tests (and the fake's own waits) most often look for in `discord.calls`, by
// a short name.

import type { FakeRoute } from "./protocol.ts";

export const ROUTES = {
	postMessage: "POST /channels/:channel/messages",
	editMessage: "PATCH /channels/:channel/messages/:message",
	deleteMessage: "DELETE /channels/:channel/messages/:message",
	callback: "POST /interactions/:interaction/:token/callback",
	getMessage: "GET /channels/:channel/messages/:message",
	bulkDelete: "POST /channels/:channel/messages/bulk-delete",
	crosspost: "POST /channels/:channel/messages/:message/crosspost",
	putMyReaction:
		"PUT /channels/:channel/messages/:message/reactions/:emoji/@me",
	putRole: "PUT /guilds/:guild/members/:user/roles/:role",
	getEmoji: "GET /guilds/:guild/emojis/:emoji",
	getGuild: "GET /guilds/:guild",
	createChannel: "POST /guilds/:guild/channels",
	editChannel: "PATCH /channels/:channel",
	deleteChannel: "DELETE /channels/:channel",
} as const satisfies { [name: string]: FakeRoute };
