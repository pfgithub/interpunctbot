// Our own minimal guild state (Phase 6, stage 3): which guilds each shard has and whether
// they're available, from READY / GUILD_CREATE / GUILD_DELETE. It tells a join apart from
// the GUILD_CREATEs that follow READY and from a guild coming back after an outage, which
// is what discord.js's guildCreate event did for us.

import { GatewayDispatchEvents } from "discord-api-types/v10";
import type { Core } from "./core";

export type GuildEvents = {
	/** The bot was added to a guild (a GUILD_CREATE for a guild its shard didn't have). */
	joined(guildId: string, memberCount: number | undefined): void,
	/** The bot was removed from a guild (GUILD_DELETE without `unavailable`). */
	left(guildId: string): void,
};

export class GuildTracker {
	/** guild id → available (false: in READY's list and not delivered yet, or an outage) */
	private guilds = new Map<string, { shard: number, available: boolean }>();

	constructor(core: Core, private on: GuildEvents) {
		core.on(GatewayDispatchEvents.Ready, ({ data, shardId }) => {
			// a fresh session: this shard's guilds are exactly READY's
			for (const [id, g] of this.guilds) if (g.shard === shardId) this.guilds.delete(id);
			for (const g of data.guilds) this.guilds.set(g.id, { shard: shardId, available: false });
		});
		core.on(GatewayDispatchEvents.GuildCreate, ({ data, shardId }) => {
			if ((data as { unavailable?: boolean }).unavailable) return;
			const known = this.guilds.get(data.id);
			this.guilds.set(data.id, { shard: shardId, available: true });
			if (!known) this.on.joined(data.id, data.member_count);
		});
		core.on(GatewayDispatchEvents.GuildDelete, ({ data }) => {
			if (data.unavailable) {
				const g = this.guilds.get(data.id);
				if (g) g.available = false;
				return;
			}
			if (!this.guilds.delete(data.id)) return;
			this.on.left(data.id);
		});
	}

	get size(): number {
		return this.guilds.size;
	}

	has(guildId: string): boolean {
		return this.guilds.has(guildId);
	}
}
