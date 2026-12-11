/** When Discord made the thing with this id (ms since the epoch). */
export function createdAt(snowflake: string): number {
	return Number((BigInt(snowflake) >> 22n) + 1420070400000n);
}
