// Which guilds each gateway shard has and whether each is available, and which events are
// joins and removals. Both the edge's guild counts (src/edge/guild-counter.ts) and the bot's own
// guild state (src/transport/guilds.ts) follow these rules:
//   - READY starts a fresh session: the shard's guilds are exactly READY's (unavailable
//     until their GUILD_CREATE). One the shard had that READY lacks removed the bot while
//     the old session couldn't see it (Discord sends no GUILD_DELETE for that): a removal.
//   - a GUILD_CREATE for a guild no shard had is a join; the GUILD_CREATEs after READY and
//     a guild back from an outage are not;
//   - a GUILD_DELETE with `unavailable` is an outage; without it, a removal.
// A GUILD_CREATE with `unavailable` is an outage too, and changes nothing here.

type Membership = { shard: number; available: boolean };

export class ShardGuilds<Id extends string = string> {
	private readonly guilds = new Map<Id, Membership>();

	/** READY on `shard` listed `listed`. Returns the guilds it removed (see above). */
	ready(shard: number, listed: readonly Id[]): Id[] {
		const keep = new Set(listed);
		const removed: Id[] = [];
		for (const [id, g] of this.guilds)
			if (g.shard === shard) {
				this.guilds.delete(id);
				if (!keep.has(id)) removed.push(id);
			}
		for (const id of listed)
			this.guilds.set(id, { shard, available: false });
		return removed;
	}

	/** An available guild's GUILD_CREATE on `shard`; true if it's a join. */
	created(shard: number, id: Id): boolean {
		const joined = !this.guilds.has(id);
		this.guilds.set(id, { shard, available: true });
		return joined;
	}

	/**
	 * A GUILD_DELETE. "removed" if the bot was removed from a guild it had, "outage" if
	 * the guild became unavailable (known or not), undefined for a removal from a guild it
	 * didn't have.
	 */
	deleted(id: Id, unavailable: boolean): "removed" | "outage" | undefined {
		const g = this.guilds.get(id);
		if (unavailable) {
			if (g) g.available = false;
			return "outage";
		}
		if (!g) return undefined;
		this.guilds.delete(id);
		return "removed";
	}

	/** Forgets the shard's guilds without counting them as removed; returns them. */
	forgetShard(shard: number): Id[] {
		const forgotten: Id[] = [];
		for (const [id, g] of this.guilds)
			if (g.shard === shard) {
				this.guilds.delete(id);
				forgotten.push(id);
			}
		return forgotten;
	}

	has(id: Id): boolean {
		return this.guilds.has(id);
	}

	shardOf(id: Id): number | undefined {
		return this.guilds.get(id)?.shard;
	}

	isAvailable(id: Id): boolean {
		return this.guilds.get(id)?.available ?? false;
	}

	/** Every guild with its shard and whether it's available. */
	entries(): IterableIterator<[Id, Readonly<Membership>]> {
		return this.guilds.entries();
	}
}
