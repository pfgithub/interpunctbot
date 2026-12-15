/** Discord's epoch (2015-01-01): the zero of a snowflake's timestamp. */
const DISCORD_EPOCH = 1420070400000;

/** When a snowflake (a message's or an interaction's id) was made, in ms since 1970. */
export function snowflakeTime(id: string): number {
	return Number(BigInt(id) >> 22n) + DISCORD_EPOCH;
}

/** Whether `id` looks like a Discord snowflake (a test's "0" or other ids don't). */
export function isSnowflake(id: string): boolean {
	return /^[1-9][0-9]{15,19}$/.test(id);
}

/** The gateway shard a guild is on, of `shardCount` shards (Discord's rule). */
export function shardOfGuild(guildId: string, shardCount: number): number {
	return Number((BigInt(guildId) >> 22n) % BigInt(shardCount));
}
