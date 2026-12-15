// Guild counts for the metrics, from the gateway events the edge relays (./gateway.ts):
// guilds per shard, joins and removals, approximate members. The same rules as the bot's
// own guild state (src/transport/guilds.ts): READY lists a shard's guilds; a GUILD_CREATE
// for a guild the shard didn't have is a join (the GUILD_CREATEs after READY and a guild
// back from an outage are not); a GUILD_DELETE with `unavailable` is an outage, without it
// a removal.
//
// Holds guild ids and member counts only, in memory; metrics carry shard ids and totals.

import { GatewayDispatchEvents } from "discord-api-types/v10";
import * as metrics from "./edge-metrics";

type Guild = { shard: number; available: boolean; members: number };

export class GuildCounter {
	private guilds = new Map<string, Guild>();
	private stopRendering = metrics.onRender(() => this.render());

	/** Stops computing the gauges (the relay closed). */
	close(): void {
		this.stopRendering();
	}

	/** A gateway dispatch (`t`, `d`) arrived on `shard`. */
	dispatch(shard: number, t: unknown, d: unknown): void {
		const data = d as {
			id?: unknown;
			guild_id?: unknown;
			unavailable?: unknown;
			member_count?: unknown;
			guilds?: unknown;
		} | null;
		if (!data) return;
		switch (t) {
			case GatewayDispatchEvents.Ready: {
				// a fresh session: the shard's guilds are exactly READY's
				this.forgetShard(shard);
				if (!Array.isArray(data.guilds)) return;
				for (const g of data.guilds as { id?: unknown }[])
					if (typeof g?.id === "string")
						this.guilds.set(g.id, {
							shard,
							available: false,
							members: 0,
						});
				return;
			}
			case GatewayDispatchEvents.GuildCreate: {
				if (typeof data.id !== "string" || data.unavailable) return;
				const members =
					typeof data.member_count === "number"
						? data.member_count
						: 0;
				if (!this.guilds.has(data.id))
					metrics.guildEvents.inc({ event: "joined" });
				this.guilds.set(data.id, { shard, available: true, members });
				return;
			}
			case GatewayDispatchEvents.GuildDelete: {
				if (typeof data.id !== "string") return;
				const g = this.guilds.get(data.id);
				if (data.unavailable) {
					metrics.guildEvents.inc({ event: "unavailable" });
					if (g) g.available = false;
				} else if (g) {
					metrics.guildEvents.inc({ event: "removed" });
					this.guilds.delete(data.id);
				}
				return;
			}
			case GatewayDispatchEvents.GuildMemberAdd:
			case GatewayDispatchEvents.GuildMemberRemove: {
				if (typeof data.guild_id !== "string") return;
				const g = this.guilds.get(data.guild_id);
				if (g)
					g.members = Math.max(
						0,
						g.members +
							(t === GatewayDispatchEvents.GuildMemberAdd
								? 1
								: -1),
					);
				return;
			}
		}
	}

	/** The shard's connection is gone (its bot process left): its guilds aren't counted. */
	forgetShard(shard: number): void {
		for (const [id, g] of this.guilds)
			if (g.shard === shard) this.guilds.delete(id);
	}

	private render(): void {
		const perShard = new Map<
			number,
			{ all: number; unavailable: number }
		>();
		let members = 0;
		for (const g of this.guilds.values()) {
			let s = perShard.get(g.shard);
			if (!s) perShard.set(g.shard, (s = { all: 0, unavailable: 0 }));
			s.all++;
			if (!g.available) s.unavailable++;
			members += g.members;
		}
		metrics.guilds.clear();
		metrics.guildsUnavailable.clear();
		for (const [shard, s] of perShard) {
			metrics.guilds.set({ shard: String(shard) }, s.all);
			metrics.guildsUnavailable.set(
				{ shard: String(shard) },
				s.unavailable,
			);
		}
		metrics.guildMembers.set({}, members);
	}
}
