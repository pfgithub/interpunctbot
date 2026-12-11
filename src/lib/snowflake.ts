/** Discord's epoch (2015-01-01): the zero of a snowflake's timestamp. */
const DISCORD_EPOCH = 1420070400000;

/** When a snowflake (a message's or an interaction's id) was made, in ms since 1970. */
export function snowflakeTime(id: string): number {
	return Number(BigInt(id) >> 22n) + DISCORD_EPOCH;
}
