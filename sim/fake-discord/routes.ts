// The REST routes the fake Discord answers, as Discord does (errors included), one file per
// kind of resource. Add one as the bot turns out to need it, with realistic behaviour.

import type { FakeDiscord } from "../fake-discord.ts";
import { applicationRoutes } from "./routes/applications.ts";
import { messageRoutes } from "./routes/messages.ts";
import { channelRoutes } from "./routes/channels.ts";
import { guildRoutes } from "./routes/guilds.ts";
import { interactionRoutes } from "./routes/interactions.ts";
import { userRoutes } from "./routes/users.ts";

export function installRoutes(fake: FakeDiscord): void {
	applicationRoutes(fake);
	messageRoutes(fake);
	channelRoutes(fake);
	guildRoutes(fake);
	interactionRoutes(fake);
	userRoutes(fake);
}
