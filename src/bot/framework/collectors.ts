// This process's transient collectors (src/bot/framework/events.ts), fed by
// src/bot/dispatcher.ts. In tests, a collector for a guild whose events go to another bot
// process fails (the edge shards by guild; collectors rely on that).

import type { GuildState } from "../../transport/guilds";
import { Collectors } from "./events";

export function createCollectors(guildState: GuildState): Collectors {
	return new Collectors(
		process.env.NODE_ENV === "test"
			? { ownsGuild: (guildId) => guildState.has(guildId) }
			: {},
	);
}
