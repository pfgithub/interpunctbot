// Deleting many rows a batch at a time, with a pause between batches, so a large backlog
// (a retention job's first run) doesn't hold a long lock or starve other queries.

import type { Knex } from "knex";
import { db } from "./connection";
import type { TableName } from "./tables";
import { sleep } from "../lib/sleep";

const PAUSE_MS = 100;

/**
 * Deletes the rows of `table` that `where` picks, `batch` at a time; returns how many.
 * `before` gets each batch's ids before they're deleted. The table needs an `id` column,
 * or `key` naming one that identifies a row.
 */
export async function deleteInBatches(
	table: TableName,
	where: (q: Knex.QueryBuilder) => Knex.QueryBuilder,
	opts: {
		batch?: number;
		key?: string;
		before?: (ids: (string | number)[]) => Promise<void>;
	} = {},
): Promise<number> {
	const batch = opts.batch ?? 5000;
	const key = opts.key ?? "id";
	let total = 0;
	for (;;) {
		const ids = (
			(await where(db()(table).select({ k: key }))
				.orderBy(key)
				.limit(batch)) as { k: string | number }[]
		).map((r) => r.k);
		if (!ids.length) return total;
		if (opts.before) await opts.before(ids);
		total += await db()(table).whereIn(key, ids).delete();
		if (ids.length < batch) return total;
		await sleep(PAUSE_MS, { unref: true });
	}
}
