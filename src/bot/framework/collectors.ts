// This process's transient collectors (src/bot/framework/events.ts), fed by
// src/bot/dispatcher.ts. In tests, a collector for a guild whose events go to another bot
// process fails (the edge shards by guild; collectors rely on that).

import { guildState } from "../connection";
import { Collectors } from "./events";

export const collectors = new Collectors(
	process.env.NODE_ENV === "test"
		? { ownsGuild: (guildId) => guildState.has(guildId) }
		: {},
);
