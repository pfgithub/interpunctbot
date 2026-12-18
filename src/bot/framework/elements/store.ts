// The `elements` table: element rows, their stage compare-and-set and the per-row lock.

import type { Knex } from "knex";

export type Row = { kind: string; stage: number; state: unknown };

/** The `elements` table. */
export class ElementStore {
	/** per row: the end of the last press queued on it in this process */
	private readonly locks = new Map<number, Promise<void>>();

	constructor(private readonly knex: () => Knex) {}

	/**
	 * Runs `fn` once the presses queued before it on row `id` are done: one element's
	 * presses one at a time in this process, so a double click waits for the first instead
	 * of losing the stage race. An element's presses come to the process with its guild's
	 * shard, so this is the common case; the stored stage check (advance) covers the rest.
	 */
	async withLock<T>(id: number, fn: () => Promise<T>): Promise<T> {
		const previous = this.locks.get(id) ?? Promise.resolve();
		let release!: () => void;
		const mine = new Promise<void>((r) => (release = r));
		const tail = previous.then(() => mine);
		this.locks.set(id, tail);
		await previous;
		try {
			return await fn();
		} finally {
			release();
			if (this.locks.get(id) === tail) this.locks.delete(id);
		}
	}

	async insert(kind: string, state: unknown, now: number): Promise<number> {
		const rows: { id: number | string }[] = await this.knex()("elements")
			.insert({
				kind,
				stage: 0,
				state: JSON.stringify(state),
				last_used: now,
			})
			.returning("id");
		// one row inserted, one returned; Postgres returns a bigint as a string
		return Number(rows[0]!.id);
	}

	async load(id: number): Promise<Row | undefined> {
		const [row]: { kind: string; stage: number; state: unknown }[] =
			await this.knex()("elements")
				.where({ id })
				.select("kind", "stage", "state");
		if (!row) return undefined;
		const state =
			typeof row.state === "string"
				? (JSON.parse(row.state) as unknown)
				: row.state;
		return { kind: row.kind, stage: Number(row.stage), state };
	}

	/** Replaces the row's state (and touches it), whatever its stage. */
	async replace(id: number, state: unknown, now: number): Promise<void> {
		await this.knex()("elements")
			.where({ id })
			.update({ state: JSON.stringify(state), last_used: now });
	}

	async delete(id: number): Promise<void> {
		await this.knex()("elements").where({ id }).delete();
	}

	/** Keeps the row from expiring for another 90 days (src/jobs/retention.ts). */
	async touch(id: number, now: number): Promise<void> {
		await this.knex()("elements").where({ id }).update({ last_used: now });
	}

	/**
	 * Stores the state at `stage + 1` if the row is still at `stage` (and touches it); false
	 * if it isn't. The per-element lock (withLock) already serialises presses in this
	 * process, and each guild's presses come to one process; this check is the backstop.
	 */
	async advance(
		id: number,
		stage: number,
		state: unknown,
		now: number,
	): Promise<boolean> {
		const updated = await this.knex()("elements")
			.where({ id, stage })
			.update({
				state: JSON.stringify(state),
				stage: stage + 1,
				last_used: now,
			});
		return updated === 1;
	}
}
