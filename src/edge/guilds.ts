// Guild counts for the metrics, from the gateway events the edge relays (./gateway.ts):
// guilds per shard, joins and removals, approximate members. Which guilds a shard has and
// which events are joins and removals: src/lib/shard-guilds.ts, as for the bot's own guild
// state (src/transport/guilds.ts).
//
// Holds guild ids and member counts only, in memory; metrics carry shard ids and totals.

import { GatewayDispatchEvents } from "discord-api-types/v10";
import { ShardGuilds } from "../lib/shard-guilds";
import * as metrics from "./edge-metrics";

export class GuildCounter {
	private guilds = new ShardGuilds();
	/** approximate member counts, of the guilds `guilds` has */
	private members = new Map<string, number>();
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
				const listed = Array.isArray(data.guilds)
					? (data.guilds as { id?: unknown }[]).flatMap((g) =>
							typeof g?.id === "string" ? [g.id] : [],
						)
					: [];
				for (const id of this.guilds.ready(shard, listed))
					this.removed(id);
				for (const id of listed) this.members.set(id, 0);
				return;
			}
			case GatewayDispatchEvents.GuildCreate: {
				if (typeof data.id !== "string" || data.unavailable) return;
				if (this.guilds.created(shard, data.id))
					metrics.guildEvents.inc({ event: "joined" });
				this.members.set(
					data.id,
					typeof data.member_count === "number"
						? data.member_count
						: 0,
				);
				return;
			}
			case GatewayDispatchEvents.GuildDelete: {
				if (typeof data.id !== "string") return;
				const change = this.guilds.deleted(data.id, !!data.unavailable);
				if (change === "outage")
					metrics.guildEvents.inc({ event: "unavailable" });
				else if (change === "removed") this.removed(data.id);
				return;
			}
			case GatewayDispatchEvents.GuildMemberAdd:
			case GatewayDispatchEvents.GuildMemberRemove: {
				if (typeof data.guild_id !== "string") return;
				const members = this.members.get(data.guild_id);
				if (members !== undefined)
					this.members.set(
						data.guild_id,
						Math.max(
							0,
							members +
								(t === GatewayDispatchEvents.GuildMemberAdd
									? 1
									: -1),
						),
					);
				return;
			}
		}
	}

	/** The shard's connection is gone (its bot process left): its guilds aren't counted. */
	forgetShard(shard: number): void {
		for (const id of this.guilds.forgetShard(shard))
			this.members.delete(id);
	}

	/** The bot was removed from the guild. */
	private removed(id: string): void {
		metrics.guildEvents.inc({ event: "removed" });
		this.members.delete(id);
	}

	private render(): void {
		const perShard = new Map<
			number,
			{ all: number; unavailable: number }
		>();
		let members = 0;
		for (const [, g] of this.guilds.entries()) {
			let s = perShard.get(g.shard);
			if (!s) perShard.set(g.shard, (s = { all: 0, unavailable: 0 }));
			s.all++;
			if (!g.available) s.unavailable++;
		}
		for (const n of this.members.values()) members += n;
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
