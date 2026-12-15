// Sliding-window counters for the edge's caps: the policy's rate and mention caps
// (./policy.ts) and the gateway relay's member request cap (./gateway.ts).

export class RateWindows {
	private hits = new Map<string, number[]>();

	/**
	 * Counts a hit for `key` if it has had fewer than `limit` in the last `windowMs`, and
	 * says whether it did; a hit past the limit isn't counted.
	 */
	take(key: string, limit: number, windowMs: number, now: number): boolean {
		const recent = (this.hits.get(key) ?? []).filter(
			(t) => now - t < windowMs,
		);
		const allowed = recent.length < limit;
		if (allowed) recent.push(now);
		this.hits.set(key, recent);
		return allowed;
	}

	/** Forgets hits older than `windowMs` (the longest window in use). */
	sweep(windowMs: number, now: number): void {
		for (const [key, list] of this.hits) {
			const fresh = list.filter((t) => now - t < windowMs);
			if (fresh.length) this.hits.set(key, fresh);
			else this.hits.delete(key);
		}
	}
}
