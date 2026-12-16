// The number a count query gives, whichever database: knex returns it as a number or a
// string (Postgres's bigint), in the first row.

/** The `n` of a `count({ n: "*" })` query; 0 if it returned no row. */
export async function countRows(q: PromiseLike<unknown[]>): Promise<number> {
	const [row] = (await q) as ({ n?: string | number } | undefined)[];
	return Number(row?.n ?? 0);
}
